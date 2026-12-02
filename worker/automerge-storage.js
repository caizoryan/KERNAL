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
import { overlappingChanges } from "../room/diff.js";

const HISTORY_CACHE_INTERVAL = 25;
const MAX_CACHED_DOCUMENTS = 8;

export function createAutomergeStorage(persistence) {
	let copy = null; // the Automerge document, once loaded or created
	let history = null;

	function historyIndex() {
		const tip = Automerge.getHeads(copy).join();
		// A merge can insert earlier Log entries, so cached positions belong to one set of tip heads.
		if (history?.tip !== tip) history = { tip, ...logPositions(copy), documents: new Map() };
		return history;
	}

	function positionHeads(n) {
		if (!copy || !Number.isInteger(n) || n < 0) throw new RangeError("invalid Log position");
		const { positions } = historyIndex();
		if (n >= positions.length) throw new RangeError("invalid Log position");
		return positions[n];
	}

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

		// Compact track metadata, oldest first; array index + 1 is the Log position. `name` labels the
		// History log's rows, so the whole Log can be read without sending every entry's operations.
		historyTimeline() {
			const frontier = new Set();
			const timeline = [];
			for (const change of orderedChanges(copy)) {
				for (const dep of change.deps) frontier.delete(dep);
				frontier.add(change.hash);
				const entry = parse(change.message);
				if (entry) timeline.push({ author: entry.author, time: entry.time ?? change.time * 1000, interleaved: frontier.size > 1, ...(entry.name && { name: entry.name }) });
			}
			return timeline;
		},

		// Synchronous lookups on the loaded copy. Position 0 is before the first Log entry.
		headsAtPosition(n) {
			return positionHeads(n).slice();
		},

		// The earliest prefix containing these changes; a merge can interleave other changes in it.
		positionOfHeads(heads) {
			if (!copy || !Array.isArray(heads)) return null;
			const { byHash } = historyIndex();
			let position = 0;
			for (const head of heads) {
				if (!byHash.has(head)) return null;
				position = Math.max(position, byHash.get(head));
			}
			return position;
		},

		documentAtPosition(n) {
			const heads = positionHeads(n);
			if (history.documents.has(n)) return structuredClone(history.documents.get(n));
			const document = Automerge.toJS(Automerge.view(copy, heads));
			if (n % HISTORY_CACHE_INTERVAL !== 0) return document;
			if (history.documents.size >= MAX_CACHED_DOCUMENTS) history.documents.delete(history.documents.keys().next().value);
			history.documents.set(n, document);
			return structuredClone(document);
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

		// The room holds its write queue while previewing or accepting, so target heads cannot
		// change between the token check and persistence. Preview never consumes the live copy.
		async mergeHistory(bytes, { branchHeads, token, sign }) {
			const source = Automerge.load(bytes);
			if (!Automerge.hasHeads(copy, branchHeads) || !Automerge.hasHeads(source, branchHeads)) {
				return { status: 409, message: "these Documents no longer share their branch point" };
			}
			const targetHeads = Automerge.getHeads(copy).sort();
			const sourceHeads = Automerge.getHeads(source).sort();
			const expected = await sign(targetHeads, sourceHeads);
			if (token !== undefined && token !== expected) return { status: 409, message: "the Documents changed since the preview; preview again" };

			const before = Automerge.toJS(copy);
			if (token === undefined) {
				const shared = latestSharedHeads(copy, source, branchHeads);
				const base = Automerge.toJS(Automerge.view(copy, shared));
				const conflicts = overlappingChanges(base, Automerge.toJS(source), before);
				const next = Automerge.merge(Automerge.clone(copy), source);
				return { preview: { before, after: Automerge.toJS(next), conflicts, token: expected } };
			}

			if (Automerge.hasHeads(copy, sourceHeads)) return {};
			const next = Automerge.merge(Automerge.clone(copy), source);
			const merged = { before, after: Automerge.toJS(next), log: entries(next) };
			await persistence.replace(Automerge.save(next)); // fold into a chunkable base, not one potentially large incremental row
			copy = next;
			return { merged };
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
			history = null;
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
	for (const change of orderedChanges(copy)) {
		const entry = parse(change.message);
		if (entry) log.push(entry);
	}
	return log;
}

// Previous updates may already have shared changes beyond the branch point. Those edits are
// common history, not new conflicts. Use the frontier of changes both copies actually know.
function latestSharedHeads(target, source, branchHeads) {
	const shared = Automerge.getChangesMetaSince(target, branchHeads).filter(({ hash }) => Automerge.hasHeads(source, [hash]));
	const heads = new Set([...branchHeads, ...shared.map(({ hash }) => hash)]);
	for (const { deps } of shared) for (const dependency of deps) heads.delete(dependency);
	return [...heads].sort();
}

function logPositions(copy) {
	const positions = [];
	const byHash = new Map();
	const heads = new Set();
	for (const change of orderedChanges(copy)) {
		// Take the frontier before each logged change, including unlogged changes such as the seed.
		if (parse(change.message)) positions.push([...heads].sort());
		for (const dep of change.deps) heads.delete(dep);
		heads.add(change.hash);
		byHash.set(change.hash, positions.length);
	}
	positions.push([...heads].sort());
	return { positions, byHash };
}

function orderedChanges(copy) {
	return inOrder(Automerge.getAllChanges(copy).map((change) => Automerge.decodeChange(change)));
}

// Changes with every change after the ones it depends on; among those ready at once, the earlier
// time first, ties by hash. The same set of changes gives the same order in every copy, so two
// merged copies hold equal Logs (the order Automerge hands them back in can differ).
function inOrder(changes) {
	const children = new Map();
	const remaining = new Map();
	const ready = [];
	for (const change of changes) {
		if (!change.deps.length) ready.push(change);
		remaining.set(change.hash, change.deps.length);
		for (const dep of change.deps) {
			if (!children.has(dep)) children.set(dep, []);
			children.get(dep).push(change);
		}
	}
	const ordered = [];
	while (ready.length) {
		// Only concurrent changes compete; in a linear Log there is never a sort or rescan.
		if (ready.length > 1) ready.sort((a, b) => b.time - a.time || (a.hash < b.hash ? 1 : -1));
		const next = ready.pop();
		ordered.push(next);
		for (const child of children.get(next.hash) ?? []) {
			const count = remaining.get(child.hash) - 1;
			remaining.set(child.hash, count);
			if (count === 0) ready.push(child);
		}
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
