// The websocket channel to one Document. Exposes the Document as a signal and sends transactions.
// Also carries this viewer's view state: restored from the server on subscribe, sent back as it changes.
//
// Own transactions show immediately: the displayed Document is the server-confirmed Document
// with this tab's pending transactions applied on top, and a gesture in progress (a drag) previewed
// on top of that, unsent, until it ends in one transaction. That rule lives in core/optimistic-document.js;
// this file only carries messages between it and the socket.
// Undo and redo are asked of the server, which appends them to the Log like any transaction.

import { batch, createSignal } from "solid-js";
import { createOptimisticDocument } from "/core/optimistic-document.js";
import { renameInView, receiveView } from "/core/view-state.js";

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
	const model = createOptimisticDocument();
	const show = () => setDocument(model.shown());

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
			model.confirm(message.document);
			position = message.position ?? message.log?.at(-1)?.position ?? 0;
			setRecent(message.log ?? []);
		} else if (message.type === "view") {
			setView(message.view);
			settle();
			return;
		} else if (message.type === "transaction") {
			const { own, before, after } = model.receive(message.entry);
			position = message.entry.position;
			// This tab's own rename already moved its view when it was sent; any other (or an undo) moves it now.
			batch(() => {
				if (!own && view()) {
					const next = receiveView(view(), after, message.entry, viewer, before);
					if (next !== view()) updateView(next);
				}
				setRecent([...recent().slice(-(RECENT - 1)), message.entry]);
				show();
			});
			settle();
			return;
		} else if (message.type === "rejected") {
			console.warn("transaction rejected:", message.message);
			const refused = model.reject(message.id);
			batch(() => {
				if (refused?.rename) followRename(refused.rename.to, refused.rename.from);
				show();
			});
			settle();
			return;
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
			model.preview(operations);
			show();
		},

		// Sends one transaction, ending any gesture preview. A `rename` ({ from, to }) moves this
		// viewer's selection with the node at once; the server does the same for every viewer's view.
		transact(transactionName, operations, { rename } = {}) {
			const transaction = { id: crypto.randomUUID(), name: transactionName, author, operations, ...(rename && { rename }) };
			model.add(transaction);
			batch(() => {
				if (rename) followRename(rename.from, rename.to);
				show();
			});
			send({ type: "transaction", transaction });
		},

		undo: () => send({ type: "undo", author }),
		redo: () => send({ type: "redo", author }),
		snapshot: () => send({ type: "snapshot" }),

		view,

		setView: updateView,
	};
}
