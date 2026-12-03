// The WebSocket channel to one Document (protocol: server/document-object.js). Pure state and messages,
// no DOM and no signals, so it is tested with a fake socket; app/document-store.js turns `state()` into
// Solid signals.
//
// Own Transactions show at once (app/optimistic.js); the server's order wins, so each `transaction`
// message re-bases what is still pending and a `rejected` one drops it. This tab's View state shows at once
// and is sent at most every VIEW_EVERY ms. A dropped socket reopens with backoff, and the server's Document
// then replaces everything (pending Transactions are dropped, not re-sent); View state is sent back.

import { renameInView } from "../engine/view-state.js";
import { createOptimisticDocument } from "./optimistic.js";

const VIEW_EVERY = 200;
const CURSOR_EVERY = 125;
const FIRST_RETRY = 500;
const LAST_RETRY = 60_000;
const GONE = [4403, 4404]; // no access any more, or no such Document: retrying is pointless

// options: { url, createSocket(url), onChange(state), id() }, plus injectable `timers` for tests.
export function createChannel({ url, createSocket = (u) => new WebSocket(u), onChange = () => {}, id = () => crypto.randomUUID(), timers = { set: (fn, delay) => setTimeout(fn, delay), clear: (timer) => clearTimeout(timer) } }) {
	const model = createOptimisticDocument();
	let socket = null;
	let retry = FIRST_RETRY;
	let retryTimer = null;
	let finished = false;
	let reconnecting = false;
	let viewTimer = null;
	let cursorTimer = null;
	let cursorWaiting = null;
	let followed = null;
	let requestHandler = null;
	let errorHandler = () => {};
	const state = { document: null, view: undefined, canEdit: false, connected: false, refused: false, position: 0, people: [], cursors: {}, camera: null, recent: [] };
	let snapshot = { ...state };
	const changed = () => onChange((snapshot = { ...state }));
	const send = (message) => {
		if (socket?.readyState === 1) socket.send(JSON.stringify(message));
	};

	function open() {
		retryTimer = null;
		const mine = (socket = createSocket(url));
		mine.addEventListener("open", () => {
			retry = FIRST_RETRY;
			state.connected = true;
			if (followed) send({ type: "follow", account: followed });
			changed();
		});
		mine.addEventListener("message", (event) => {
			if (mine !== socket) return;
			try {
				receive(JSON.parse(event.data));
			} catch {
				// An entry that does not apply means this copy has drifted: drop the socket, and the reconnect brings a fresh Document.
				errorHandler("out of sync with the server: reconnecting");
				mine.close();
			}
		});
		mine.addEventListener("close", (event) => mine === socket && closed(event));
	}

	function closed(event) {
		Object.assign(state, { connected: false, people: [], cursors: {} });
		reconnecting = true;
		if (finished) return;
		if (GONE.includes(event.code)) {
			finished = true;
			state.refused = true;
		} else {
			retryTimer = timers.set(open, retry);
			retry = Math.min(retry * 2, LAST_RETRY);
		}
		changed();
	}

	// A renamed node keeps its place in this viewer's View state (ADR 0002); the server has moved its copy.
	const followRename = (from, to) => {
		if (state.view) updateView(renameInView(state.view, from, to));
	};

	function updateView(view) {
		state.view = view;
		changed();
		if (viewTimer) return;
		viewTimer = timers.set(() => {
			viewTimer = null;
			send({ type: "view", view: state.view });
		}, VIEW_EVERY);
	}

	async function answer(message) {
		const mine = socket;
		try {
			if (!requestHandler) throw new Error("the viewer is still starting");
			const result = await requestHandler(message);
			if (mine === socket) send({ type: "response", id: message.id, result });
		} catch (error) {
			if (mine === socket) send({ type: "response", id: message.id, error: error.message });
		}
	}

	function receive(message) {
		switch (message.type) {
			case "document":
				if (model.pendingCount()) errorHandler(`${model.pendingCount()} unsent change${model.pendingCount() === 1 ? " was" : "s were"} discarded when the connection was restored`);
				model.confirm(message.document);
				Object.assign(state, { document: model.shown(), position: message.position, canEdit: message.canEdit, recent: message.log });
				break;
			case "sync-notice":
				errorHandler(message.message);
				break;
			case "sync":
				Object.assign(state, { document: model.sync(message.document), position: message.position, recent: message.log });
				break;
			case "view":
				// After a reconnect this tab's own View state is newer than the server's copy.
				if (reconnecting && state.view != null) send({ type: "view", view: state.view });
				else state.view = message.view;
				reconnecting = false;
				break;
			case "transaction": {
				const { own } = model.receive(message.entry, message.id);
				if (!own && message.entry.rename && state.view) state.view = renameInView(state.view, message.entry.rename.from, message.entry.rename.to);
				Object.assign(state, { document: model.shown(), position: state.position + 1, recent: [...state.recent.slice(-19), message.entry] });
				break;
			}
			case "rejected": {
				const refused = model.reject(message.id);
				errorHandler(message.message);
				if (refused?.rename) followRename(refused.rename.to, refused.rename.from);
				state.document = model.shown();
				break;
			}
			case "presence":
				state.people = message.people;
				break;
			case "cursor": {
				const { [message.viewer]: _left, ...others } = state.cursors;
				state.cursors = message.at ? { ...others, [message.viewer]: { account: message.account, name: message.name, at: message.at } } : others;
				break;
			}
			case "camera":
				if (message.account === followed) state.camera = { account: message.account, ...message.camera };
				break;
			case "access":
				state.canEdit = message.canEdit;
				break;
			case "request":
				answer(message);
				return;
		}
		changed();
	}

	open();

	return {
		// The latest state: { document, view (undefined until the server answers, null if it has none), canEdit,
		// connected, refused, position, people, cursors, camera, recent }.
		state: () => snapshot,
		base: model.base,

		// The page registers what answers a viewer RPC `{ id, method, params }` (getOutputs, screenshot, exportFrame).
		onRequest(handler) {
			requestHandler = handler;
		},
		// Told why a Transaction was refused, by the server or here.
		onError(handler) {
			errorHandler = handler;
		},

		// Sends one Transaction, ending any gesture preview. A `rename` ({ from, to }) moves this viewer's selection
		// with the node at once. While disconnected it is refused (it would be dropped on reconnect).
		transact(name, operations, { rename } = {}) {
			if (!state.canEdit) return errorHandler("this Document is view-only for you");
			if (!state.connected) {
				state.document = (model.preview(null), model.shown());
				changed();
				return errorHandler("not connected: the change was not sent");
			}
			const transaction = { id: id(), name, operations, ...(rename && { rename }) };
			model.add(transaction);
			state.document = model.shown();
			if (rename) followRename(rename.from, rename.to);
			changed();
			send({ type: "transaction", transaction });
		},

		// Shows a gesture's operations locally without sending them; null clears it.
		preview(operations) {
			if (operations?.length && !state.canEdit) return;
			state.document = (model.preview(operations), model.shown());
			changed();
		},

		undo: () => send({ type: "undo" }),
		redo: () => send({ type: "redo" }),
		setView: updateView,

		// This tab's pointer in Board coordinates, at most every CURSOR_EVERY ms; null when it left.
		cursor(at) {
			cursorWaiting = at;
			if (at === null) return send({ type: "cursor", at: null });
			if (cursorTimer) return;
			send({ type: "cursor", at });
			cursorTimer = timers.set(() => {
				cursorTimer = null;
				if (cursorWaiting) send({ type: "cursor", at: cursorWaiting });
			}, CURSOR_EVERY);
		},

		// Follow this Account's pan and zoom (null stops).
		follow(account) {
			followed = account || null;
			state.camera = null;
			changed();
			send({ type: "follow", account: followed });
		},

		close() {
			finished = true;
			for (const timer of [retryTimer, viewTimer, cursorTimer]) timers.clear(timer);
			socket?.close();
		},
	};
}
