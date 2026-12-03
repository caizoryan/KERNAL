// What a viewer sees of one Document: the server-confirmed Document, this tab's pending Transactions on
// top, and a gesture's preview on top of that. No socket, no DOM, no signals; used by app/channel.js.
//
// The server's order always wins. Each pending Transaction keeps the Document it produced, so the server
// echoing the oldest one just promotes that Document to confirmed (the shown Document keeps its identity),
// and only another author's entry (or an undo) makes the pending ones re-apply on top of it (rebase).
// A pending Transaction that does not apply is left out of what is shown, without throwing.

import { applyOperations } from "../engine/operations.js";

const run = (document, { operations }) => applyOperations(document, operations).document;

export function createOptimisticDocument() {
	let confirmed = null;
	let pending = []; // { transaction, after, applied }: `after` is the Document with it applied (or the one before, if it did not apply)
	let base = null; // confirmed plus pending
	let preview = null; // operations of the gesture in progress
	let shown = null;

	const tryApply = (document, transaction) => {
		try {
			return { document: run(document, transaction), applied: true };
		} catch {
			return { document, applied: false };
		}
	};
	// Re-applies the pending Transactions from index `from` on, keeping the Documents before it.
	const rebuild = (from = 0) => {
		let document = from > 0 ? pending[from - 1].after : confirmed;
		pending = pending.map((step, index) => {
			if (index < from) return step;
			const result = tryApply(document, step.transaction);
			document = result.document;
			return { transaction: step.transaction, after: document, applied: result.applied };
		});
		base = document;
	};
	const reshow = () => (shown = preview && base ? tryApply(base, { operations: preview }).document : base);

	return {
		shown: () => shown,
		base: () => base,
		pendingCount: () => pending.length,

		// Replaces everything with a Document from the server; pending Transactions and preview are dropped.
		confirm(document) {
			confirmed = base = document;
			pending = [];
			return reshow();
		},

		// A merge introduces changes already reduced by the server, so rebase pending edits on its snapshot.
		sync(document) {
			confirmed = document;
			rebuild();
			return reshow();
		},

		// A Transaction this tab sent: shown at once, pending until the server answers. Ends the preview.
		add(transaction) {
			preview = null;
			const result = tryApply(base, transaction);
			pending.push({ transaction, after: result.document, applied: result.applied });
			base = result.document;
			return reshow();
		},

		// Shows a gesture's operations on top without keeping them; null clears it.
		preview(operations) {
			preview = operations ?? null;
			return reshow();
		},

		// The server committed `entry` (any author, undo included); `id` is the sender's Transaction id. An own echo that
		// matches what was sent just promotes the Document already computed; one that differs is applied as the server's result.
		// Returns whether it was one of this tab's pending Transactions, and the confirmed Document before and after.
		receive(entry, id) {
			const before = confirmed;
			const own = id !== undefined && pending.some(({ transaction }) => transaction.id === id);
			const oldest = pending[0];
			if (oldest && oldest.transaction.id === id && oldest.applied && JSON.stringify(oldest.transaction.operations) === JSON.stringify(entry.operations)) {
				confirmed = oldest.after;
				pending = pending.slice(1);
			} else {
				confirmed = run(confirmed, entry);
				pending = pending.filter(({ transaction }) => transaction.id !== id);
				rebuild();
			}
			reshow();
			return { own, before, after: confirmed };
		},

		// The server refused the Transaction with this id. Returns it, or undefined if it was not pending.
		reject(id) {
			const index = pending.findIndex(({ transaction }) => transaction.id === id);
			if (index < 0) return undefined;
			const refused = pending[index].transaction;
			pending = pending.filter((_, at) => at !== index);
			rebuild(index);
			reshow();
			return refused;
		},
	};
}
