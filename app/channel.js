// The websocket channel to one Document. Exposes the Document as a signal and sends transactions.
//
// Own transactions show immediately: the displayed Document is the server-confirmed Document
// with this tab's pending transactions applied on top. The server's order always wins.
// A gesture in progress (a drag) is previewed on top of that, unsent, until it ends in one transaction.
// Undo and redo are asked of the server, which appends them to the Log like any transaction.

import { createSignal } from "solid-js";
import { applyTransaction } from "/core/operations.js";

const RECENT = 20;

export function connect(name, author) {
	const [document, setDocument] = createSignal(null);
	const [recent, setRecent] = createSignal([]); // latest Log entries, newest last
	let confirmed = null;
	let pending = [];
	let preview = null; // operations of the gesture in progress, shown but not sent

	const show = () =>
		setDocument(
			[...pending, ...(preview ? [{ operations: preview }] : [])].reduce((document, transaction) => {
				try {
					return applyTransaction(document, transaction);
				} catch {
					return document;
				}
			}, confirmed),
		);

	const socket = new WebSocket(`ws://${location.host}/ws`);
	const send = (message) => socket.send(JSON.stringify(message));

	socket.addEventListener("open", () => send({ type: "subscribe", document: name }));
	socket.addEventListener("message", ({ data }) => {
		const message = JSON.parse(data);
		if (message.type === "document") {
			confirmed = message.document;
			pending = [];
			setRecent(message.log ?? []);
		} else if (message.type === "transaction") {
			confirmed = applyTransaction(confirmed, message.entry);
			pending = pending.filter((transaction) => transaction.id !== message.entry.id);
			setRecent([...recent().slice(-(RECENT - 1)), message.entry]);
		} else if (message.type === "rejected") {
			console.warn("transaction rejected:", message.message);
			pending = pending.filter((transaction) => transaction.id !== message.id);
		}
		show();
	});

	return {
		document,
		recent,

		// Shows a gesture's operations locally without sending them; null clears it.
		preview(operations) {
			preview = operations;
			show();
		},

		// Sends one transaction, ending any gesture preview.
		transact(transactionName, operations) {
			const transaction = { id: crypto.randomUUID(), name: transactionName, author, operations };
			preview = null;
			pending.push(transaction);
			show();
			send({ type: "transaction", transaction });
		},

		undo: () => send({ type: "undo", author }),
		redo: () => send({ type: "redo", author }),
		snapshot: () => send({ type: "snapshot" }),
	};
}
