// The Document as an Automerge document (ADRs 0015, 0021, 0025): pure, no Worker APIs. Used by
// DocumentObject. A Transaction is applied once, straight onto the Automerge draft, as one change whose
// message is the Log entry (name, author, time, operations, inverse), so the Log and each Account's
// undo order are rebuilt from the bytes alone. Nothing here runs at import time: workerd cannot make
// random numbers outside a request.

import * as Automerge from "@automerge/automerge";
import { applyOperations } from "../engine/operations.js";
import { checkOperations, checkRename } from "../engine/shape.js";

const EMPTY_DOCUMENT = { nodes: {}, edges: {}, components: {} };

// Two paths name the same field, or one holds the other.
const related = (a, b) => a.slice(0, Math.min(a.length, b.length)).every((key, i) => key === b[i]);

// "undo undo move node" -> "move node"
const original = (name) => name.replace(/^undo /, "");

function parse(message) {
	try {
		const entry = JSON.parse(message ?? "");
		return Array.isArray(entry?.operations) ? entry : null;
	} catch {
		return null;
	}
}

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
	const log = [];
	const stacks = new Map();
	const track = (entry) => {
		const stack = stacks.get(entry.author) ?? stacks.set(entry.author, []).get(entry.author);
		if (entry.undoes === undefined) stack.push(log.length);
		else stack.pop();
		log.push(entry);
	};
	for (const change of Automerge.getAllChanges(copy)) {
		const entry = parse(Automerge.decodeChange(change).message);
		if (entry) track(entry);
	}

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
		const logged = JSON.parse(JSON.stringify(entry)); // exactly what a reload reads back
		track(logged);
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
			return write(surviving(target, index, account), { name: `undo ${original(target.name)}`, author: account, undoes: index + 1, ...(rename && { rename }) });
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
