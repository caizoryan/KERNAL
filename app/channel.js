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
import { applyCursor, createCursorSender } from "/core/cursors.js";
import { renameInView, receiveView } from "/core/view-state.js";

const RECENT = 20;
const HISTORY_DEBOUNCE = 120;
const HISTORY_TIMEOUT = 15000;

// `viewer` identifies this tab: it authors the tab's transactions and keys its view state.
// `username` is the signed-in Account's, in the cloud: the server then authors this tab's
// Transactions, undo and redo as that username, so entries by it are this person's own. It may be a
// function, read as entries arrive, so the socket can open before the Account has answered.
export function connect(name, viewer, username = null) {
	const usernameNow = typeof username === "function" ? username : () => username;
	const author = viewer;
	const [liveDocument, setLiveDocument] = createSignal(null);
	const [livePosition, setLivePosition] = createSignal(-1);
	const [timeline, setTimeline] = createSignal([]);
	const [canEdit, setCanEdit] = createSignal(false);
	const [historyPosition, setHistoryPosition] = createSignal(null);
	const [historical, setHistorical] = createSignal(null);
	const [historyError, setHistoryError] = createSignal(null);
	const [blockedEdit, setBlockedEdit] = createSignal(0);
	const lookingBack = () => historyPosition() !== null;
	const document = () => historical()?.document ?? liveDocument();
	const displayedPosition = () => historical()?.position ?? livePosition();
	// The heads the shown Log position named when it arrived (none while live).
	const displayedHeads = () => historical()?.heads ?? null;
	const historyPending = () => lookingBack() && (historical()?.position !== historyPosition() || staleHistory());
	const [staleHistory, setStaleHistory] = createSignal(false);
	let historyRequest = null;
	let historyTimer = null;
	const [recent, setRecent] = createSignal([]); // latest Log entries, newest last
	const [connected, setConnected] = createSignal(false);
	const [people, setPeople] = createSignal([]); // who has the Document open, with their selections; read only, never applied to this view
	const [cursors, setCursors] = createSignal({}); // other Viewers' pointers: viewer → { username, at } in Board coordinates; read only, ephemeral
	const [camera, setCamera] = createSignal(null); // the followed person's { username, camera }; read only, ephemeral
	let followed = null; // who this tab follows, asked again on every (re)subscribe
	const [view, setView] = createSignal(undefined); // undefined until the server answers; null if it has none
	let sendViewTimer = null;
	let requestHandler = null;
	const waiting = new Set();
	const settle = () => {
		if (!liveDocument() || view() === undefined) return;
		for (const waiter of waiting)
			if (livePosition() >= waiter.position) {
				clearTimeout(waiter.timer);
				waiting.delete(waiter);
				waiter.resolve();
			}
	};
	const model = createOptimisticDocument();
	const show = () => setLiveDocument(model.shown());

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

	// A dropped socket is reopened with backoff (0.5 s doubling to 1 minute), not while the tab is hidden
	// (it tries at once when the tab is shown again), and never once the server has said the Document is gone
	// or this viewer may not have it: a close of 4403 or 4404, or a refused upgrade (the page cannot see the
	// status of a refused upgrade, so a socket that never opened is followed by one ask of /access, and a
	// 401, 403 or 404 there ends it too). `refused` then says so. On reconnect the server's
	// Document replaces everything: pending Transactions and any gesture preview are dropped, not
	// re-sent. This tab's View state is kept and sent back, since the server's copy may be behind it.
	let socket = null;
	let retryDelay = 500;
	let retryTimer = null;
	let waitingForTab = false;
	const [refused, setRefused] = createSignal(false);
	const MAX_RETRY = 60_000;
	let reconnecting = false;
	const send = (message) => {
		if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
	};

	function cancelHistoryRequest() {
		clearTimeout(historyTimer);
		historyTimer = null;
		historyRequest = null;
	}

	function goLive(error = null) {
		cancelHistoryRequest();
		batch(() => {
			setHistoryError(error);
			setHistoryPosition(null);
			setHistorical(null);
			setStaleHistory(false);
			if (view()?.historyPosition != null) updateView({ ...view(), historyPosition: null });
		});
	}

	function requestHistory() {
		cancelHistoryRequest();
		const position = historyPosition();
		if (!connected() || position === null) return;
		historyTimer = setTimeout(() => {
			const id = `history-${crypto.randomUUID()}`;
			historyRequest = id;
			send({ type: "history", id, position });
			historyTimer = setTimeout(() => goLive("The Log position did not arrive."), HISTORY_TIMEOUT);
		}, HISTORY_DEBOUNCE);
	}

	function seek(position) {
		if (!Number.isInteger(position) || position < 0 || position > livePosition()) return;
		if (position === livePosition()) return goLive();
		batch(() => {
			setHistoryError(null);
			setHistoryPosition(position);
			model.preview(null);
			show();
			updateView({ ...view(), historyPosition: position });
		});
		requestHistory();
	}

	function editAllowed() {
		if (!lookingBack()) return true;
		setBlockedEdit((n) => n + 1);
		return false;
	}

	const tabHidden = () => globalThis.document?.hidden === true;

	function open() {
		retryTimer = null;
		waitingForTab = false;
		let opened = false;
		socket = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws?document=${encodeURIComponent(name)}`); // the Worker routes the socket by the id in the query
		socket.addEventListener("open", () => ((opened = true), subscribe()));
		socket.addEventListener("message", receive);
		socket.addEventListener("close", (event) => closed(event, opened));
	}

	globalThis.document?.addEventListener?.("visibilitychange", () => {
		if (tabHidden() || !waitingForTab || refused()) return;
		retryDelay = 500;
		open();
	});

	function subscribe() {
		retryDelay = 500;
		setConnected(true);
		send({
			type: "subscribe",
			document: name,
			viewer,
			headless: new URLSearchParams(location.search).has("headless"),
			viewport: { width: innerWidth, height: innerHeight },
		});
		if (followed) send({ type: "follow", username: followed });
	}

	async function receive({ data, target }) {
		if (target && target !== socket) return;
		const message = JSON.parse(data);
		if (message.type === "request") {
			try {
				if (!requestHandler) throw new Error("browser client is still starting");
				const result = await requestHandler(message);
				// A reply belongs to the socket that asked; a newer one never saw the request.
				if (target === socket) send({ type: "response", id: message.id, result });
			} catch (error) {
				if (target === socket) send({ type: "response", id: message.id, error: error.message });
			}
			return;
		}
		if (message.type === "cursor") {
			setCursors(applyCursor(cursors(), message));
			return;
		}
		if (message.type === "camera") {
			if (message.username === followed) setCamera({ username: message.username, camera: message.camera });
			return;
		}
		if (message.type === "presence") {
			setPeople(message.people ?? []);
			return;
		}
		if (message.type === "access") return void setCanEdit(message.canEdit);
		if (message.type === "history" || (message.type === "rejected" && message.id?.startsWith("history-"))) {
			if (message.id !== historyRequest) return;
			cancelHistoryRequest();
			if (message.type === "rejected") return goLive(message.message);
			batch(() => {
				setHistorical({ document: message.document, position: message.position, heads: message.heads ?? null });
				setStaleHistory(false);
			});
			return;
		}
		if (message.type === "document") {
			model.confirm(message.document);
			batch(() => {
				setLivePosition(message.position ?? message.log?.at(-1)?.position ?? 0);
				setRecent(message.log ?? []);
				setTimeline(message.timeline ?? []);
				if (message.canEdit !== undefined) setCanEdit(message.canEdit);
				show();
			});
		} else if (message.type === "view") {
			batch(() => {
				if (reconnecting && view() !== undefined) send({ type: "view", view: view() });
				else setView(message.view);
				const position = view()?.historyPosition;
				if (Number.isInteger(position) && position >= 0 && position < livePosition()) {
					setHistoryPosition(position);
					setStaleHistory(true);
					requestHistory();
				} else if (lookingBack() || position != null) goLive();
			});
			reconnecting = false;
		} else if (message.type === "transaction") {
			const { own, before, after } = model.receive(message.entry);
			// This tab's own rename already moved its view when it was sent; any other (or an undo) moves it now.
			batch(() => {
				setLivePosition(message.entry.position);
				if (!own && view() && !lookingBack()) {
					const me = usernameNow();
					const mine = me !== null && message.entry.author === me;
					const next = receiveView(view(), after, message.entry, mine ? me : viewer, before);
					if (next !== view()) updateView(next);
				}
				setRecent(message.log ?? [...recent().slice(-(RECENT - 1)), message.entry]);
				if (message.timeline) {
					setTimeline(message.timeline);
					if (lookingBack()) {
						if (historyPosition() >= livePosition()) goLive();
						else {
							setStaleHistory(true);
							requestHistory();
						}
					}
				} else setTimeline([...timeline(), { author: message.entry.author, time: message.entry.time, ...(message.entry.name && { name: message.entry.name }) }]);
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
		settle();
	}

	// Whether the server's answer means retrying is pointless: the Document is gone (4404) or this viewer lost it (4403).
	const final = (code) => code === 4403 || code === 4404;

	async function giveUp() {
		setRefused(true);
		console.warn("the Document channel is closed for good: the Document is gone, or you no longer have access to it");
	}

	// A socket that never opened was probably refused at the upgrade: ask whether the Document is there for this viewer.
	async function refusedUpgrade() {
		try {
			const status = (await fetch(`/api/documents/${encodeURIComponent(name)}/access`, { cache: "no-store" })).status;
			return status === 401 || status === 403 || status === 404;
		} catch {
			return false;
		}
	}

	function closed(event, opened = true) {
		cancelHistoryRequest();
		setConnected(false);
		setPeople([]);
		setCursors({});
		for (const waiter of waiting) {
			clearTimeout(waiter.timer);
			waiter.reject(new Error("Document channel disconnected"));
		}
		waiting.clear();
		reconnecting = true;
		if (final(event?.code)) return void giveUp();
		const delay = retryDelay;
		retryDelay = Math.min(retryDelay * 2, MAX_RETRY);
		const retry = () => {
			retryTimer = null;
			if (tabHidden()) waitingForTab = true;
			else open();
		};
		if (opened) retryTimer = setTimeout(retry, delay);
		else
			refusedUpgrade().then((over) => {
				if (over) giveUp();
				else retryTimer = setTimeout(retry, delay);
			});
	}

	// This tab's pointer, at most 8 times a second; nothing is sent while disconnected (send checks the socket).
	const pointer = createCursorSender({ send });

	open();

	return {
		onRequest(handler) {
			requestHandler = handler;
		},
		waitForPosition(target) {
			if (livePosition() >= target && liveDocument() && view() !== undefined) return Promise.resolve();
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
		liveDocument,
		livePosition,
		timeline,
		canEdit,
		lookingBack,
		displayedPosition,
		displayedHeads,
		historyPosition,
		historyPending,
		historyError,
		blockedEdit,
		editAllowed,
		seek,
		goLive: () => goLive(),
		recent,
		connected,
		refused,
		people,
		cursors,
		camera,

		// Follow this person's pan and zoom (null stops): the room then relays their camera here.
		follow(username) {
			followed = username || null;
			setCamera(null);
			send({ type: "follow", username: followed });
		},

		// The pointer is at `at` on the Board ({ x, y }, Board coordinates), or has left it (null).
		cursor: (at) => (at ? pointer.move(at) : pointer.leave()),

		// Shows a gesture's operations locally without sending them; null clears it.
		preview(operations) {
			if (operations?.length && !editAllowed()) return;
			model.preview(operations);
			show();
		},

		// Sends one transaction, ending any gesture preview. A `rename` ({ from, to }) moves this
		// viewer's selection with the node at once; the server does the same for every viewer's view.
		// While disconnected the transaction is refused (and any preview cleared): it would only be dropped on reconnect.
		transact(transactionName, operations, { rename } = {}) {
			if (!editAllowed()) return;
			if (!connected()) {
				console.warn("transaction not sent, disconnected:", transactionName);
				model.preview(null);
				show();
				return;
			}
			const transaction = { id: crypto.randomUUID(), name: transactionName, author, operations, ...(rename && { rename }) };
			model.add(transaction);
			batch(() => {
				if (rename) followRename(rename.from, rename.to);
				show();
			});
			send({ type: "transaction", transaction });
		},

		undo: () => { if (!lookingBack()) send({ type: "undo", author }); },
		redo: () => { if (!lookingBack()) send({ type: "redo", author }); },
		snapshot: () => { if (editAllowed()) send({ type: "snapshot" }); },

		view,

		setView: updateView,
	};
}
