// What a viewer sees of one Document: the server-confirmed Document, this tab's pending Transactions
// on top, and a gesture's preview on top of that. No socket, no DOM, no signals (ADR 0013: Documents
// are immutable values that share structure).
//
// The server's order always wins. Each pending Transaction keeps the Document it produced, so:
// - a preview is one apply on the cached base (confirmed plus pending);
// - the server echoing the oldest pending Transaction just promotes its cached Document to confirmed,
//   and the shown Document keeps its identity;
// - only another author's Transaction (or an undo) forces the pending ones to be re-applied.
// A pending Transaction that does not apply is left out of what is shown, without throwing.

import { applyTransaction } from "./operations.js";

// `apply(document, transaction)` is injectable so tests can count or freeze.
export function createOptimisticDocument({ apply = applyTransaction } = {}) {
	let confirmed = null;
	let pending = []; // { transaction, after }: `after` is the Document with it applied (or the one before, if it did not apply)
	let base = null; // confirmed plus pending
	let preview = null; // operations of the gesture in progress
	let shown = null;

	const tryApply = (document, transaction) => {
		try {
			return { document: apply(document, transaction), applied: true };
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
	const reshow = () => {
		shown = preview && base ? tryApply(base, { operations: preview }).document : base;
		return shown;
	};

	return {
		// The current Document to show; null before the first confirm.
		shown: () => shown,

		// Replaces everything with a Document from the server; pending Transactions and preview are dropped.
		confirm(document) {
			confirmed = document;
			pending = [];
			base = document;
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

		// The server applied `entry` (any author, undo and redo included). `own` identifies pending
		// Transactions; confirmed `before`/`after` let selection follow remote removals without
		// mistaking an optimistic local delete or preview for a remote removal.
		receive(entry) {
			const before = confirmed;
			const own = pending.some(({ transaction }) => transaction.id === entry.id);
			const oldest = pending[0];
			if (oldest && oldest.transaction.id === entry.id && oldest.applied) {
				// Nothing arrived in between: the Document already computed is the confirmed one.
				confirmed = oldest.after;
				pending = pending.slice(1);
			} else {
				confirmed = apply(confirmed, entry);
				pending = pending.filter(({ transaction }) => transaction.id !== entry.id);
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
