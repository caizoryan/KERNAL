// The websocket channel to one Document. Exposes the Document as a signal and sends transactions.
// Also carries this viewer's view state: restored from the server on subscribe, sent back as it changes.
//
// Own transactions show immediately: the displayed Document is the server-confirmed Document
// with this tab's pending transactions applied on top. The server's order always wins.

import { createSignal } from "solid-js";
import { applyTransaction } from "/core/operations.js";

export function connect(name, viewer) {
	const [document, setDocument] = createSignal(null);
	const [view, setView] = createSignal(undefined); // undefined until the server answers; null if it has none
	let sendViewTimer = null;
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

	socket.addEventListener("open", () => send({ type: "subscribe", document: name, viewer }));
	socket.addEventListener("message", ({ data }) => {
		const message = JSON.parse(data);
		if (message.type === "document") {
			confirmed = message.document;
			pending = [];
		} else if (message.type === "view") {
			setView(message.view);
			return;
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
			const transaction = { id: crypto.randomUUID(), name: transactionName, author: viewer, operations };
			pending.push(transaction);
			show();
			send({ type: "transaction", transaction });
		},

		snapshot: () => send({ type: "snapshot" }),

		view,

		// View state changes often (every pan step), so it is shown at once and sent at most every 200 ms.
		setView(next) {
			setView(next);
			if (sendViewTimer) return;
			sendViewTimer = setTimeout(() => {
				sendViewTimer = null;
				send({ type: "view", view: view() });
			}, 200);
		},
	};
}
