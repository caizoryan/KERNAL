// The websocket channel to one Document. Exposes the Document as a signal and sends transactions.
//
// Own transactions show immediately: the displayed Document is the server-confirmed Document
// with this tab's pending transactions applied on top. The server's order always wins.

import { createSignal } from "solid-js";
import { applyTransaction } from "/core/operations.js";

export function connect(name, author) {
	const [document, setDocument] = createSignal(null);
	let confirmed = null;
	let pending = [];

	const show = () =>
		setDocument(
			pending.reduce((document, transaction) => {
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
		} else if (message.type === "transaction") {
			confirmed = applyTransaction(confirmed, message.entry);
			pending = pending.filter((transaction) => transaction.id !== message.entry.id);
		} else if (message.type === "rejected") {
			console.warn("transaction rejected:", message.message);
			pending = pending.filter((transaction) => transaction.id !== message.id);
		}
		show();
	});

	return {
		document,

		transact(transactionName, operations) {
			const transaction = { id: crypto.randomUUID(), name: transactionName, author, operations };
			pending.push(transaction);
			show();
			send({ type: "transaction", transaction });
		},

		snapshot: () => send({ type: "snapshot" }),
	};
}
