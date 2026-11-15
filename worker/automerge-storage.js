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

		// The Automerge document itself, for the sync protocol (ticket 06) and per-Account undo (ticket 09).
		copy: () => copy,
	};
	return storage;
}

// The Log entries in a copy, oldest first: the message of every change that carries one.
export function entries(copy) {
	const log = [];
	for (const change of Automerge.getAllChanges(copy)) {
		const entry = parse(Automerge.decodeChange(change).message);
		if (entry) log.push(entry);
	}
	return log;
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
