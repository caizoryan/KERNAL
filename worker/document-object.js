// The Document Durable Object: one per Document, a thin adapter over the platform-free Document
// room (room/document-room.js) with the object's SQLite storage and its websockets as Viewers.
// The same websocket protocol as server/main.js. Plain (non-hibernating) websockets for now, so
// the room's in-memory state lives as long as a tab is connected.
//
// The agent tools reach a Document through this object's methods (Workers RPC): read, apply, undo, log,
// view, views, viewers, getOutputs, screenshot, reloadComponents. Outputs and screenshots are
// asked of a connected tab only (ADR 0014): with none, "no viewer connected".
//
// Requests from the Worker:
//   POST /create            starts an empty Document (no-op if there is one)
//   GET  /ws                websocket upgrade (the Viewer sends `subscribe` first). In the cloud the Worker
//                           has authenticated it and says who in x-account-username; every Transaction,
//                           undo and redo from that connection is then authored by that username.
//   POST /reload-components asks every connected tab to reload components; { viewers: [...] }
//   GET  /sync              websocket upgrade for a peer room: binary Automerge sync messages (the Worker takes one only in Local mode, until API keys)
//
// With a PEER var (the URL of another Worker) the object keeps a /sync websocket open to that
// Worker's copy of the same Document and syncs both ways, reconnecting (by alarm) when it drops. It starts
// when the object is next asked for something or its retry alarm fires, so a restarted Worker catches up when its Document
// is next opened. No authentication yet.

import { DurableObject } from "cloudflare:workers";
import { createDocumentRoom } from "../room/document-room.js";
import { createViewerResults } from "../agent/viewer-results.js";
import { createDurableStorage } from "./do-storage.js";
import { access } from "./access.js";
import { documentStore } from "./document-store.js";
import { coreVersions } from "./component-versions.js";
import { withHeldComponents } from "../core/component-versions.js";

const SNAPSHOT_EVERY = 10_000; // ms between snapshots of a changed Document
const REQUEST_TIMEOUT = 10_000;
const PEER_RETRY = 2_000; // ms before reconnecting to a peer that dropped
const VIEW_ONLY_MAY = new Set(["subscribe", "response", "view"]);
const DOCUMENT = "document"; // what the results service calls this object's one Document

export class DocumentObject extends DurableObject {
	#storage = createDurableStorage(this.ctx.storage.sql, { transactionSync: (run) => this.ctx.storage.transactionSync(run) });
	#callers = new Map(); // socket → { account, owner, role, signedIn, canEdit }: who each open connection is, for Role and link changes
	#link = "off"; // the Document's link access, as the Worker last said
	#room = createDocumentRoom({ storage: this.#storage, send: send, accounts: this.env.MODE === "cloud" });
	// Result requests to tabs; no headless fallback.
	#results = createViewerResults({
		documents: { read: () => this.#room.read(), log: () => this.#room.log() },
		views: { get: (_name, viewer) => this.#room.view(viewer), all: () => this.#room.views() },
		timeout: REQUEST_TIMEOUT,
	});

	// The agent tools' view of the Document (Workers RPC: methods on the class, not fields).
	read() {
		return this.#room.read();
	}
	log() {
		return this.#room.log();
	}
	view(viewer) {
		return this.#room.view(viewer);
	}
	views() {
		return this.#room.views();
	}
	// An agent's Transaction places nodes by `owner/name`; the Document is made to hold the newest
	// Core version of each (a tab does this itself, before sending).
	async apply(transaction) {
		const { latest } = await coreVersions(this.env);
		return this.#changed(await this.#room.apply(withHeldComponents(await this.#room.read(), transaction, latest)));
	}
	async undo(author) {
		return this.#changed(await this.#room.undo(author));
	}
	// `account` (cloud): only tabs signed in as that Account answer or are listed.
	viewers(account) {
		return this.#results.viewers(account);
	}
	getOutputs(params, account) {
		return this.#results.getOutputs(DOCUMENT, params, account);
	}
	screenshot(params, account) {
		return this.#results.screenshot(DOCUMENT, params, account);
	}
	reloadComponents() {
		return this.#results.reloadComponents(DOCUMENT);
	}

	#changed(entry) {
		this.#scheduleSnapshot();
		return entry;
	}

	#document = null; // this Document's id, learnt from the first request that names it
	#peer = null; // the websocket to the peer Worker, or "connecting"

	constructor(ctx, env) {
		super(ctx, env);
		this.#document = ctx.storage.kv.get("id") ?? null;
		this.#room.onChange(() => this.#scheduleSnapshot());
	}

	async fetch(request) {
		const { pathname, searchParams } = new URL(request.url);
		// The Worker says which Document this is, so a change can be reported to the index, and an alarm can reach the peer after a restart with no request.
		const named = searchParams.get("document");
		if (named) {
			this.#document = named;
			this.ctx.storage.kv.put("id", named);
		}
		this.#followPeer();
		if (pathname === "/sync") {
			if (request.headers.get("upgrade") !== "websocket") return new Response("expected a websocket", { status: 426 });
			const { 0: client, 1: server } = new WebSocketPair();
			server.accept();
			this.#syncOver(server);
			return new Response(null, { status: 101, webSocket: client });
		}
		if (pathname === "/create") {
			await this.#storage.create();
			return new Response(null, { status: 204 });
		}
		if (pathname === "/reload-components") {
			const reloaded = await this.reloadComponents().catch((error) => (error.code === "VIEWER_UNAVAILABLE" ? { viewers: [] } : Promise.reject(error)));
			return Response.json(reloaded);
		}
		// Access changed: { account, role } (an Account's Role: "view", "edit" or null, removed) or { link } ("off", "view" or "edit").
		if (pathname === "/access") {
			const change = await request.json();
			this.#accessChanged(change);
			return new Response(null, { status: 204 });
		}
		// The Document was deleted (to the trash): every open connection closes.
		if (pathname === "/deleted") {
			for (const socket of this.#callers.keys()) socket.close(4404, "this Document was deleted");
			return new Response(null, { status: 204 });
		}
		// The Document left the trash for good: its content goes too.
		if (pathname === "/purge") {
			for (const socket of this.#callers.keys()) socket.close(4404, "this Document was deleted");
			await this.ctx.storage.deleteAlarm();
			await this.ctx.storage.deleteAll();
			return new Response(null, { status: 204 });
		}
		if (request.headers.get("upgrade") !== "websocket") return new Response("expected a websocket", { status: 426 });
		const username = request.headers.get("x-account-username");
		const { 0: client, 1: server } = new WebSocketPair();
		// Cloud: x-account-id (absent when signed out), x-owner, x-role (their own Role, or empty) and x-link say who
		// this is; Access says what they may do, again whenever a Role or the link changes. Local mode sends none: all may.
		const cloud = request.headers.has("x-link");
		const caller = { account: request.headers.get("x-account-id"), owner: request.headers.get("x-owner") === "1", role: request.headers.get("x-role") || null, signedIn: Boolean(username), canEdit: true };
		if (cloud) {
			this.#link = request.headers.get("x-link");
			caller.canEdit = this.#mayDo(caller).edit;
		}
		this.#accept(server, username, caller);
		return new Response(null, { status: 101, webSocket: client });
	}

	// `username`: the Account this connection acts as (cloud), whose name every author becomes;
	// null in local mode, where the tab's own author stands.
	#accept(socket, username, caller) {
		socket.accept();
		this.#callers.set(socket, caller);
		socket.addEventListener("message", async ({ data }) => {
			let message = {};
			try {
				message = JSON.parse(data);
				// A Viewer with view only looks around (subscribes, answers, moves its view) but changes nothing.
				if (!caller.canEdit && !VIEW_ONLY_MAY.has(message.type)) throw new Error("you have view access to this Document, not edit");
				if (message.type === "subscribe") {
					await this.#room.ready();
					const viewer = String(message.viewer ?? "anonymous");
					this.#results.attach(socket, DOCUMENT, viewer, message.headless === true, caller.account ?? null);
					await this.#room.connect(socket, { viewer, headless: message.headless === true, viewport: message.viewport, account: username ? { username } : undefined });
				} else if (message.type === "response") {
					this.#results.respond(socket, message);
				} else {
					if (message.type === "view") this.#results.touch(socket);
					await this.#room.receive(socket, username ? authoredBy(username, message) : message);
					this.#scheduleSnapshot();
				}
			} catch (error) {
				send(socket, { type: "rejected", id: message.transaction?.id, message: error.message });
			}
		});
		const close = () => {
			this.#callers.delete(socket);
			this.#results.detach(socket);
			this.#room.disconnect(socket);
		};
		socket.addEventListener("close", close);
		socket.addEventListener("error", close);
	}

	// Opens the websocket to the peer Worker, if there is one to open and none is open.
	async #followPeer() {
		const peer = this.env.PEER;
		if (!peer || !this.#document || this.#peer) return;
		this.#peer = "connecting";
		const retry = () => {
			this.#peer = null;
			// An alarm, not a timer: it also wakes an object that went idle, or was restarted, meanwhile.
			this.ctx.storage.getAlarm().then((alarm) => (alarm === null || alarm > Date.now() + PEER_RETRY ? this.ctx.storage.setAlarm(Date.now() + PEER_RETRY) : undefined));
		};
		try {
			// PEER is the other Worker's URL, or (in tests) a service binding to it.
			const path = `/sync?document=${this.#document}`;
			const init = { headers: { upgrade: "websocket" } };
			const response = typeof peer === "string" ? await fetch(new URL(path, peer), init) : await peer.fetch(new URL(path, "http://peer"), init);
			const socket = response.webSocket;
			if (!socket) throw new Error(`peer refused: ${response.status}`);
			socket.accept();
			this.#peer = socket;
			this.#syncOver(socket, retry);
		} catch {
			retry();
		}
	}

	// Runs the sync protocol with the room on the other end of `socket`: messages in are merged, and
	// whatever the room has for the peer, now and after every later change, is sent.
	#syncOver(socket, closed = () => {}) {
		const peer = this.#room.peer();
		let queue = Promise.resolve(); // one thing at a time, in order
		const later = (run) => (queue = queue.then(run).catch(() => {}));
		const pump = async () => {
			for (let message = await peer.generate(); message; message = await peer.generate()) socket.send(message.slice().buffer);
		};
		const stop = this.#room.onChange(() => later(pump));
		socket.addEventListener("message", ({ data }) =>
			later(async () => {
				await peer.receive(new Uint8Array(typeof data.arrayBuffer === "function" ? await data.arrayBuffer() : data)); // a Blob or an ArrayBuffer
				await pump();
			}),
		);
		const close = () => {
			stop();
			closed();
		};
		socket.addEventListener("close", close);
		socket.addEventListener("error", close);
		later(pump);
	}

	#mayDo({ owner, role, signedIn }) {
		return access({ owner, role, link: this.#link, signedIn });
	}

	// Each open connection follows Access at once: one that may no longer view is closed, one that may
	// no longer edit stops its edits, one that may now edit is allowed them. Link access reaches signed-out
	// visitors as well as Accounts without a Role. (The Owner never has a Role, so is never named by one.)
	#accessChanged({ account, role, link }) {
		if (link) this.#link = link;
		for (const [socket, caller] of this.#callers) {
			if (role !== undefined && caller.account === account) caller.role = role;
			else if (role !== undefined) continue;
			const may = this.#mayDo(caller);
			if (!may.view) socket.close(4403, "your access to this Document was removed");
			else caller.canEdit = may.edit;
		}
	}

	#scheduleSnapshot() {
		this.ctx.storage.getAlarm().then((alarm) => alarm ?? this.ctx.storage.setAlarm(Date.now() + SNAPSHOT_EVERY));
	}

	async alarm() {
		await this.#room.snapshotIfChanged();
		const id = this.ctx.storage.kv.get("id");
		if (id) await documentStore(this.env).touch(id);
		this.#followPeer(); // reconnects a peer that dropped (this alarm may be the retry)
	}
}

// A client's message with its author replaced: a client says who it is only by being signed in.
function authoredBy(username, message) {
	if (message.type === "transaction") return { ...message, transaction: { ...message.transaction, author: username } };
	if (message.type === "undo" || message.type === "redo") return { ...message, author: username };
	return message;
}

function send(socket, message) {
	try {
		socket.send(JSON.stringify(message));
	} catch {
		// a socket that closed mid-broadcast must not stop the others being sent to
	}
}
