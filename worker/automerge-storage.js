// Room storage holding the Document as an Automerge copy (ADRs 0015, 0025). It satisfies the same
// contract as room/memory-storage.js: load() -> { snapshot, log }, appendLog(entry),
// saveSnapshot(snapshot). Only servers use it: Automerge is imported here and nowhere the browser
// loads. The room above never sees Automerge; it gets plain, JSON-shaped Documents and Log entries.
//
// Each Transaction becomes one Automerge change. The change's message is the whole Log entry
// (name, author, inverse, and the rest), so the Log and the undo order are rebuilt from the copy
// alone, and travel with the change when copies merge. Nothing here runs at import time: workerd
// cannot make random numbers outside a request, so a copy is only created or loaded when asked.
//
// Bytes go to a `persistence`: { read() -> { base, changes }, append(change), replace(base) }.
// `base` is a whole saved copy (or null), `changes` the incremental changes made since it. A
// snapshot compacts the changes into a new base, so no single stored value grows with the history.

import * as Automerge from "@automerge/automerge";
import { EMPTY_DOCUMENT } from "../room/memory-storage.js";

export function createAutomergeStorage(persistence) {
	let copy = null; // the Automerge document, once loaded or created

	async function loadCopy() {
		const { base, changes } = await persistence.read();
		if (!base) throw new Error("no Document");
		let loaded = Automerge.load(base);
		for (const change of changes) loaded = Automerge.loadIncremental(loaded, change);
		return loaded;
	}

	const storage = {
		async exists() {
			return Boolean((await persistence.read()).base);
		},

		// Starts a copy from a plain Document; does nothing if there already is one.
		async create(document = EMPTY_DOCUMENT) {
			if (await storage.exists()) return;
			copy = Automerge.from(structuredClone(document));
			await persistence.replace(Automerge.save(copy));
		},

		async load() {
			copy = await loadCopy();
			const log = entries(copy);
			return { snapshot: { logPosition: log.length, document: Automerge.toJS(copy) }, log };
		},

		// Applies the entry's Operations as one Automerge change carrying the entry, and stores it.
		// Throws, leaving the copy as it was, if an Operation does not apply.
		async appendLog(entry) {
			copy ??= await loadCopy();
			const before = Automerge.getHeads(copy);
			const message = JSON.stringify(entry);
			let next = Automerge.change(copy, { message }, (draft) => {
				for (const operation of entry.operations) applyOperation(draft, operation);
			});
			if (Automerge.getHeads(next).join() === before.join()) next = Automerge.emptyChange(copy, { message }); // a Transaction with no Operations still takes a place in the Log
			await persistence.append(Automerge.saveSince(next, before));
			copy = next;
		},

		// Compacts: the whole copy becomes the base and the incremental changes go. The snapshot
		// passed in is ignored; the copy is the truth.
		async saveSnapshot() {
			copy ??= await loadCopy();
			await persistence.replace(Automerge.save(copy));
		},

		// A session with one peer copy, over the Automerge sync protocol. `generate()` is the next
		// message for the peer (bytes) or null when there is nothing to say; `receive(bytes)` merges
		// what the peer sent, saves it, and returns { before, after, log } (plain Documents and the
		// merged Log) or null when it changed nothing. A peer may send a copy where there is none yet.
		peer() {
			let state = Automerge.initSyncState();
			let empty = null;
			return {
				// The heads both copies are known to share when that is every head of this copy (the peer has everything
				// here), else null.
				inSync() {
					if (!copy) return null;
					const shared = Automerge.decodeSyncState(Automerge.encodeSyncState(state)).sharedHeads;
					const heads = Automerge.getHeads(copy);
					return shared.length === heads.length && heads.every((head) => shared.includes(head)) ? heads : null;
				},
				async generate() {
					if (!copy && (await storage.exists())) copy = await loadCopy();
					const [next, message] = Automerge.generateSyncMessage(copy ?? (empty ??= Automerge.init()), state); // with no copy yet, it says so, and the peer sends its own
					state = next;
					return message;
				},
				async receive(message) {
					if (!copy && (await storage.exists())) copy = await loadCopy();
					const old = copy ?? Automerge.init();
					const before = Automerge.getHeads(old);
					const plainBefore = Automerge.toJS(old); // an Automerge document cannot be read once it has been merged into
					const [next, nextState] = Automerge.receiveSyncMessage(old, state, message);
					state = nextState;
					const heads = Automerge.getHeads(next);
					if (heads.join() === before.join()) {
						if (copy) copy = next; // the old value is spent even when nothing changed
						return null;
					}
					if (copy) await persistence.append(Automerge.saveSince(next, before));
					else await persistence.replace(Automerge.save(next));
					const result = { before: plainBefore, after: Automerge.toJS(next), log: entries(next) };
					copy = next;
					return result;
				},
			};
		},

		// The Automerge document itself, for per-Account undo (ticket 09).
		copy: () => copy,

		// Forgets the in-memory copy (the stored one was removed or replaced behind this).
		forget() {
			copy = null;
		},

		// The whole copy as bytes (null when there is none), and the heads it is at.
		async save() {
			if (!copy && (await storage.exists())) copy = await loadCopy();
			return copy ? Automerge.save(copy) : null;
		},
		async heads() {
			if (!copy && (await storage.exists())) copy = await loadCopy();
			return copy ? Automerge.getHeads(copy) : null;
		},
		// Makes saved bytes this Document's copy (a Document that has none yet).
		async adopt(bytes) {
			copy = Automerge.load(bytes);
			await persistence.replace(Automerge.save(copy));
		},
	};
	return storage;
}

// The Log entries in a copy, oldest first: the message of every change that carries one.
export function entries(copy) {
	const log = [];
	for (const change of inOrder(Automerge.getAllChanges(copy).map((change) => Automerge.decodeChange(change)))) {
		const entry = parse(change.message);
		if (entry) log.push(entry);
	}
	return log;
}

// Changes with every change after the ones it depends on; among those ready at once, the earlier
// time first, ties by hash. The same set of changes gives the same order in every copy, so two
// merged copies hold equal Logs (the order Automerge hands them back in can differ).
function inOrder(changes) {
	const waiting = new Map(changes.map((change) => [change.hash, change]));
	const done = new Set();
	const ordered = [];
	while (waiting.size) {
		let next = null;
		for (const change of waiting.values()) {
			if (!change.deps.every((dep) => done.has(dep))) continue;
			if (!next || change.time < next.time || (change.time === next.time && change.hash < next.hash)) next = change;
		}
		waiting.delete(next.hash);
		done.add(next.hash);
		ordered.push(next);
	}
	return ordered;
}

function parse(message) {
	try {
		const entry = JSON.parse(message ?? "");
		return Array.isArray(entry?.operations) ? entry : null;
	} catch {
		return null;
	}
}

// The same three Operations as core/operations.js, applied to an Automerge draft.
function applyOperation(root, { type, path, value }) {
	if (!Array.isArray(path) || path.length === 0) throw new Error(`${type}: path must be a non-empty array`);
	let parent = root;
	for (const key of path.slice(0, -1)) {
		if (parent === null || typeof parent !== "object" || !(key in parent)) throw new Error(`nothing at ${path.join("/")}`);
		parent = parent[key];
	}
	if (parent === null || typeof parent !== "object") throw new Error(`${path.join("/")} is not a container`);
	const key = path.at(-1);
	if (type === "set") {
		if (!(key in parent)) throw new Error(`nothing at ${path.join("/")}`);
		parent[key] = structuredClone(value);
	} else if (type === "insert") {
		if (Array.isArray(parent)) {
			if (!Number.isInteger(key) || key < 0 || key > parent.length) throw new Error(`insert: bad index ${path.join("/")}`);
			parent.splice(key, 0, structuredClone(value));
		} else if (key in parent) throw new Error(`insert: ${path.join("/")} already exists`);
		else parent[key] = structuredClone(value);
	} else if (type === "remove") {
		if (!(key in parent)) throw new Error(`nothing at ${path.join("/")}`);
		if (Array.isArray(parent)) parent.splice(key, 1);
		else delete parent[key];
	} else {
		throw new Error(`unknown operation "${type}"`);
	}
}

// In-memory persistence, for tests and hosts that keep nothing on disk. Bytes are copied each way.
export function createMemoryPersistence() {
	let base = null;
	let changes = [];
	return {
		async read() {
			return { base: base && base.slice(), changes: changes.map((change) => change.slice()) };
		},
		async append(change) {
			changes.push(change.slice());
		},
		async replace(next) {
			base = next.slice();
			changes = [];
		},
	};
}
