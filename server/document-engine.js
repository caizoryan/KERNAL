// The Document as an Automerge document (ADRs 0015, 0021, 0025): pure, no Worker APIs. Used by
// DocumentObject. A Transaction is applied once, straight onto the Automerge draft, as one change whose
// message is the Log entry (name, author, time, operations, inverse), so the Log and each Account's
// undo order are rebuilt from the bytes alone. Nothing here runs at import time: workerd cannot make
// random numbers outside a request.

import * as Automerge from "@automerge/automerge";
import { applyOperations, insert } from "../engine/operations.js";
import { checkOperations, checkRename } from "../engine/shape.js";
import { documentDiff, restoreNode } from "../engine/document-diff.js";
import { atPosition, compareBranch, decodeHistory } from "./history.js";

const EMPTY_DOCUMENT = { nodes: {}, edges: {}, components: {} };

export const startSync = () => Automerge.initSyncState();

function validCopy(copy) {
	const plain = Automerge.toJS(copy);
	for (const key of Object.keys(EMPTY_DOCUMENT)) {
		const value = plain[key];
		if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid Document snapshot");
		checkOperations(Object.entries(value).map(([id, value]) => insert([key, id], value)));
	}
}


// Two paths name the same field, or one holds the other.
const related = (a, b) => a.slice(0, Math.min(a.length, b.length)).every((key, i) => key === b[i]);

// "undo undo move node" -> "move node"
const original = (name) => name.replace(/^undo /, "");

// Transactions arrive from clients: check their shape before they touch the copy.
function validate({ name, operations, rename } = {}) {
	if (typeof name !== "string" || !name) throw new Error("a Transaction needs a name");
	if (!Array.isArray(operations) || operations.some((operation) => !operation || typeof operation !== "object")) throw new Error("a Transaction needs operations");
	checkOperations(operations);
	checkRename(rename);
}

// A Document from nothing (`initial` a plain Document), or from saved bytes: a whole copy and the
// incremental changes saved after it.
export function createDocumentEngine({ initial = EMPTY_DOCUMENT, base, changes = [] } = {}) {
	let copy;
	if (base) {
		copy = Automerge.load(base);
		for (const change of changes) copy = Automerge.loadIncremental(copy, change);
	} else copy = Automerge.from(structuredClone(initial));

	let saved = Automerge.getHeads(copy); // what markSaved() last recorded as stored
	let plain = null; // the Document as plain JSON, until the next commit
	// The Log, decoded once here and then extended by each commit (never re-decoded), and each
	// Account's not-yet-undone entries, oldest first, as indexes into the Log.
	let history = decodeHistory(copy);
	let { log } = history;
	const stacks = new Map();
	const redos = new Map(); // each Account's undo entries it can still redo, oldest first: a fresh Transaction clears them
	const track = (entry, index) => {
		const stack = stacks.get(entry.author) ?? stacks.set(entry.author, []).get(entry.author);
		const redo = redos.get(entry.author) ?? redos.set(entry.author, []).get(entry.author);
		const drop = (list, hash) => {
			const at = hash ? list.findIndex((i) => log[i].hash === hash) : list.length - 1;
			if (at !== -1) list.splice(at, 1);
		};
		if (entry.redoes !== undefined) {
			drop(redo, entry.redoesHash);
			stack.push(index); // a redo can be undone again
		} else if (entry.undoes !== undefined) {
			drop(stack, entry.undoesHash);
			redo.push(index);
		} else {
			stack.push(index);
			redo.length = 0;
		}
	};
	const refresh = () => {
		history = decodeHistory(copy);
		({ log } = history);
		stacks.clear();
		redos.clear();
		log.forEach(track);
	};
	log.forEach(track);

	const current = () => (plain ??= Automerge.toJS(copy));

	// Applies `operations` as one Automerge change carrying the Log entry, whose inverse is known only
	// once they are applied. Throws, leaving the copy as it was, if an operation does not apply.
	function write(operations, fields) {
		const entry = { ...fields, time: Date.now(), operations };
		const options = { time: Math.floor(entry.time / 1000) };
		const apply = (draft) => {
			entry.inverse = applyOperations(draft, operations, { mutable: true }).inverse;
			options.message = JSON.stringify(entry);
		};
		const before = Automerge.getHeads(copy).join();
		let next = Automerge.change(copy, options, apply);
		if (Automerge.getHeads(next).join() === before) next = Automerge.emptyChange(copy, options); // a Transaction with no operations still takes a place in the Log
		copy = next;
		plain = null;
		const heads = Automerge.getHeads(copy);
		const logged = { ...JSON.parse(JSON.stringify(entry)), hash: heads[0], heads };
		log.push(logged);
		track(logged, log.length - 1);
		return logged;
	}

	// The inverse operations of `target` that still apply and touch no field another Account changed
	// in a later entry (ADR 0021).
	function surviving(target, index, author) {
		const theirs = log.slice(index + 1).filter((entry) => entry.author !== author).flatMap((entry) => entry.operations.map((operation) => operation.path));
		let document = current();
		const kept = [];
		for (const operation of target.inverse) {
			if (theirs.some((path) => related(path, operation.path))) continue;
			try {
				document = applyOperations(document, [operation]).document;
				kept.push(operation);
			} catch {
				// the thing it would change is gone: leave it out
			}
		}
		return kept;
	}

	function adopt(next, author) {
		if (Automerge.getHeads(copy).join() === Automerge.getHeads(next).join()) return false;
		validCopy(next);
		if (author) {
			const before = new Set(log.map(({ hash }) => hash));
			for (const entry of decodeHistory(next).log) {
				if (before.has(entry.hash)) continue;
				if (entry.author !== author && entry.author !== "local") throw new Error("a sync peer may send only changes by its Account");
				validate(entry);
			}
		}
		copy = next;
		plain = null;
		refresh();
		return true;
	}

	return {
		document: current,
		// The Log, oldest first; an entry's index + 1 is its position.
		log: () => log,

		// Commits a Transaction ({ name, operations, rename? }) as `account`; returns the Log entry.
		commit(transaction, account) {
			validate(transaction);
			const { name, operations, rename } = transaction;
			return write(operations, { name, author: account, ...(rename && { rename }) });
		},

		// Reverts `account`'s latest not-yet-undone entry as a new one, keeping fields others changed since.
		undo(account) {
			const index = stacks.get(account)?.at(-1);
			if (index === undefined) throw new Error("nothing to undo");
			const target = log[index];
			const rename = target.rename && { from: target.rename.to, to: target.rename.from };
			return write(surviving(target, index, account), { name: `undo ${original(target.name)}`, author: account, undoes: index + 1, undoesHash: target.hash, ...(rename && { rename }) });
		},

		// Reverts `account`'s latest undo that nothing it did since has cleared, as a new entry (the undone Transaction again).
		redo(account) {
			const index = redos.get(account)?.at(-1);
			if (index === undefined) throw new Error("nothing to redo");
			const target = log[index];
			const rename = target.rename && { from: target.rename.to, to: target.rename.from };
			return write(surviving(target, index, account), { name: original(target.name), author: account, redoes: index + 1, redoesHash: target.hash, ...(rename && { rename }) });
		},

		heads: () => Automerge.getHeads(copy),
		hasHeads: (heads) => Automerge.hasHeads(copy, heads),
		validateCopy: () => validCopy(copy),
		mergeSync(bytes, author) {
			return adopt(Automerge.merge(Automerge.clone(copy), Automerge.load(bytes)), author);
		},
		sendSync(state) {
			return Automerge.generateSyncMessage(copy, state);
		},
		receiveSync(state, message, { author, canEdit = true } = {}) {
			const [next, updated] = Automerge.receiveSyncMessage(Automerge.clone(copy), state, message);
			if (!canEdit && Automerge.getHeads(copy).join() !== Automerge.getHeads(next).join()) throw new Error("the cloud refused changes to a view-only Document");
			return { state: updated, changed: adopt(next, author) };
		},
		at(position) {
			return atPosition(copy, history, position);
		},
		branch(position) {
			const { heads } = atPosition(copy, history, position);
			return { heads, bytes: Automerge.save(Automerge.clone(Automerge.view(copy, heads))) };
		},
		bookmark(name, position, account, id) {
			const { heads } = atPosition(copy, history, position);
			const version = { name, heads, author: account, createdAt: Date.now() };
			const operations = current().namedVersions ? [insert(["namedVersions", id], version)] : [insert(["namedVersions"], { [id]: version })];
			return write(operations, { name: `name version ${name}`, author: account });
		},
		restore(position, account, node, manifest) {
			const { document } = atPosition(copy, history, position);
			const { operations, dropped } = node ? restoreNode(current(), document, node, manifest) :
				{ operations: documentDiff(current(), { ...document, ...(current().namedVersions && { namedVersions: current().namedVersions }) }), dropped: [] };
			return { entry: write(operations, { name: node ? `restore ${node}` : "restore Document", author: account }), dropped };
		},
		merge(bytes, branchHeads, accepted) {
			const { next, token, operations, conflicts } = compareBranch(copy, bytes, branchHeads);
			if (accepted === undefined) return { token, operations, conflicts };
			if (accepted !== token) throw new Error("the Documents changed; preview the merge again");
			copy = next;
			plain = null;
			refresh();
			return { operations, conflicts };
		},

		// The whole copy as bytes.
		save: () => Automerge.save(copy),

		// The incremental bytes not yet stored, or null if there are none. Call markSaved() once they are.
		unsaved() {
			return Automerge.getHeads(copy).join() === saved.join() ? null : Automerge.saveSince(copy, saved);
		},
		markSaved() {
			saved = Automerge.getHeads(copy);
		},
	};
}
