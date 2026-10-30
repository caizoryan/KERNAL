// The websocket channel to one Document. Exposes the Document as a signal and sends transactions.
// Also carries this viewer's view state: restored from the server on subscribe, sent back as it changes.
//
// Own transactions show immediately: the displayed Document is the server-confirmed Document
// with this tab's pending transactions applied on top. The server's order always wins.
// A gesture in progress (a drag) is previewed on top of that, unsent, until it ends in one transaction.
// Undo and redo are asked of the server, which appends them to the Log like any transaction.

import { createSignal } from "solid-js";
import { applyTransaction } from "/core/operations.js";
import { renameInView } from "/core/view-state.js";

const RECENT = 20;

// `viewer` identifies this tab: it authors the tab's transactions and keys its view state.
export function connect(name, viewer) {
	const author = viewer;
	const [document, setDocument] = createSignal(null);
	const [recent, setRecent] = createSignal([]); // latest Log entries, newest last
	const [connected, setConnected] = createSignal(false);
	const [view, setView] = createSignal(undefined); // undefined until the server answers; null if it has none
	let sendViewTimer = null;
	let requestHandler = null;
	let position = -1;
	const waiting = new Set();
	const settle = () => {
		if (!document() || view() === undefined) return;
		for (const waiter of waiting)
			if (position >= waiter.position) {
				clearTimeout(waiter.timer);
				waiting.delete(waiter);
				waiter.resolve();
			}
	};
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
			}, confirmed)
		);

	// A renamed node keeps its place in this viewer's View state (ADR 0002); the server has moved its copy.
	const followRename = (from, to) => {
		if (view()) updateView(renameInView(view(), from, to));
	};

	// View state changes often (every pan step), so it is shown at once and sent at most every 200 ms.
	function updateView(next) {
		setView(next);
		if (sendViewTimer) return;
		sendViewTimer = setTimeout(() => {
			sendViewTimer = null;
			send({ type: "view", view: view() });
		}, 200);
	}

	const socket = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
	const send = (message) => socket.send(JSON.stringify(message));

	socket.addEventListener("open", () => {
		setConnected(true);
		send({
			type: "subscribe",
			document: name,
			viewer,
			headless: new URLSearchParams(location.search).has("headless"),
			viewport: { width: innerWidth, height: innerHeight },
		});
	});
	socket.addEventListener("message", async ({ data }) => {
		const message = JSON.parse(data);
		if (message.type === "request") {
			try {
				if (!requestHandler) throw new Error("browser client is still starting");
				const result = await requestHandler(message);
				if (socket.readyState === WebSocket.OPEN) send({ type: "response", id: message.id, result });
			} catch (error) {
				if (socket.readyState === WebSocket.OPEN) send({ type: "response", id: message.id, error: error.message });
			}
			return;
		}
		if (message.type === "document") {
			confirmed = message.document;
			position = message.position ?? message.log?.at(-1)?.position ?? 0;
			pending = [];
			setRecent(message.log ?? []);
		} else if (message.type === "view") {
			setView(message.view);
			settle();
			return;
		} else if (message.type === "transaction") {
			confirmed = applyTransaction(confirmed, message.entry);
			position = message.entry.position;
			// This tab's own rename already moved its view when it was sent; any other (or an undo) moves it now.
			const sentHere = pending.some((transaction) => transaction.id === message.entry.id);
			pending = pending.filter((transaction) => transaction.id !== message.entry.id);
			if (message.entry.rename && !sentHere) followRename(message.entry.rename.from, message.entry.rename.to);
			setRecent([...recent().slice(-(RECENT - 1)), message.entry]);
		} else if (message.type === "rejected") {
			console.warn("transaction rejected:", message.message);
			const refused = pending.find((transaction) => transaction.id === message.id);
			if (refused?.rename) followRename(refused.rename.to, refused.rename.from);
			pending = pending.filter((transaction) => transaction.id !== message.id);
		}
		show();
		settle();
	});
	socket.addEventListener("close", () => {
		setConnected(false);
		for (const waiter of waiting) {
			clearTimeout(waiter.timer);
			waiter.reject(new Error("Document channel disconnected"));
		}
		waiting.clear();
	});

	return {
		onRequest(handler) {
			requestHandler = handler;
		},
		waitForPosition(target) {
			if (position >= target && document() && view() !== undefined) return Promise.resolve();
			return new Promise((resolve, reject) => {
				const waiter = { position: target, resolve, reject };
				waiter.timer = setTimeout(() => {
					waiting.delete(waiter);
					reject(new Error("browser has not received the requested Document version"));
				}, 15000);
				waiting.add(waiter);
			});
		},
		document,
		recent,
		connected,

		// Shows a gesture's operations locally without sending them; null clears it.
		preview(operations) {
			preview = operations;
			show();
		},

		// Sends one transaction, ending any gesture preview. A `rename` ({ from, to }) moves this
		// viewer's selection with the node at once; the server does the same for every viewer's view.
		transact(transactionName, operations, { rename } = {}) {
			const transaction = { id: crypto.randomUUID(), name: transactionName, author, operations, ...(rename && { rename }) };
			preview = null;
			pending.push(transaction);
			if (rename) followRename(rename.from, rename.to);
			show();
			send({ type: "transaction", transaction });
		},

		undo: () => send({ type: "undo", author }),
		redo: () => send({ type: "redo", author }),
		snapshot: () => send({ type: "snapshot" }),

		view,

		setView: updateView,
	};
}
