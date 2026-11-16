// The Document Durable Object: one per Document, a thin adapter over the platform-free Document
// room (room/document-room.js) with the object's SQLite storage and its websockets as Viewers.
// The websocket protocol is the one app/channel.js speaks. Plain (non-hibernating) websockets for now, so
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
//   GET  /sync              websocket upgrade for a peer room: binary Automerge sync messages. The Worker takes one from
//                           a Local Worker's peer (no key) and, in the cloud, from an API key (x-role says edit or view: a
//                           view-only peer that sends changes is closed with 4403; a deleted Document or removed access, 4404)
//   POST /follow            starts syncing with the cloud now (the Local server's account sync)
//   POST /reset             forgets this copy and rebuilds it from the cloud (the Account lost edit); body keeps the id
//   GET  /copy              the copy's bytes, and POST /adopt makes bytes this Document's copy (saving offline edits as a new Document)
//   GET  /unsynced          { unsynced: boolean }: the copy holds changes the cloud has not been seen to have
//
// With a PEER var (the URL of another Worker) the object keeps a /sync websocket open to that
// Worker's copy of the same Document and syncs both ways, reconnecting (by alarm) when it drops. It starts
// when the object is next asked for something or its retry alarm fires, so a restarted Worker catches up when its Document
// is next opened. With CLOUD_KEY it sends `Authorization: Bearer <key>` (worker/cloud-link.js). When the cloud answers 404 or
// closes with 4404 the Document is gone there, and 4403 means it refused this copy's changes: the account sync
// (worker/account-sync.js) is told, and decides (drop, or save the copy as a new Document and rebuild).

import { DurableObject } from "cloudflare:workers";
import { createDocumentRoom } from "../room/document-room.js";
import { createViewerResults } from "../agent/viewer-results.js";
import { createDurableStorage } from "./do-storage.js";
import { access } from "./access.js";
import { documentStore } from "./document-store.js";
import { coreVersions } from "./component-versions.js";
import { withHeldComponents, withOwnedCoreNames, repairBareCoreNames } from "../core/component-versions.js";
import { cloudFetch, cloudPeer, cloudConfigured } from "./cloud-link.js";
import * as Automerge from "@automerge/automerge";

const SNAPSHOT_EVERY = 10_000; // ms between snapshots of a changed Document
const REQUEST_TIMEOUT = 10_000;
const CONNECT_WAIT = 5_000; // ms a short request waits for the link to the cloud to open
const CONNECT_STALE = 15_000; // ms after which a link still "connecting" is taken to be lost
const PEER_RETRY = 2_000; // ms before reconnecting to a peer that dropped
const VIEW_ONLY_MAY = new Set(["subscribe", "response", "view", "cursor"]);
const DOCUMENT = "document"; // what the results service calls this object's one Document

export class DocumentObject extends DurableObject {
	#storage = createDurableStorage(this.ctx.storage.sql, { transactionSync: (run) => this.ctx.storage.transactionSync(run) });
	#callers = new Map(); // socket → { account, owner, role, signedIn, canEdit }: who each open connection is, for Role and link changes
	#syncs = new Map(); // socket → { account, canEdit }: peers syncing over /sync (cloud): API keys, never link access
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
	// An agent's Transaction places nodes by `owner/name` (a bare Core name, "rect", is taken as
	// "core/rect"); the Document is made to hold the newest Core version of each (a tab does this
	// itself, before sending).
	async apply(transaction) {
		const { latest } = await coreVersions(this.env);
		return this.#changed(await this.#room.apply(withHeldComponents(await this.#room.read(), withOwnedCoreNames(transaction, latest), latest)));
	}
	// Once per object: a Document whose nodes name Core components bare (made by an agent before
	// agents' names were owned, or brought from an older server) is repaired in one Transaction, so
	// those nodes run instead of showing as unknown components. Only the finished state is kept.
	#repaired = false;
	async #repairBareNames() {
		if (this.#repaired) return;
		const { latest } = await coreVersions(this.env);
		const operations = repairBareCoreNames(await this.#room.read(), latest);
		if (operations.length) await this.#changed(await this.#room.apply({ name: "name components by owner", author: "core", operations }));
		this.#repaired = true;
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
	#connecting = 0; // when the link last started connecting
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
		const following = this.#followPeer();
		// A connection to the cloud is only carried through while a request is open: short requests wait for it (a few seconds at most).
		const upgrading = request.headers.get("upgrade") === "websocket";
		if (!upgrading) await Promise.race([following, new Promise((resolve) => setTimeout(resolve, CONNECT_WAIT))]);
		if (pathname === "/sync") {
			if (request.headers.get("upgrade") !== "websocket") return new Response("expected a websocket", { status: 426 });
			const { 0: client, 1: server } = new WebSocketPair();
			server.accept();
			// Cloud: the Worker has authenticated an API key and says who and whether they may edit; Local: no one asks.
			const account = request.headers.get("x-account-id");
			const caller = { account, canEdit: request.headers.get("x-role") !== "view" };
			if (account) this.#syncs.set(server, caller);
			this.#syncOver(server, { caller, closed: () => this.#syncs.delete(server) });
			return new Response(null, { status: 101, webSocket: client });
		}
		if (pathname === "/follow") {
			return new Response(null, { status: 204 });
		}
		if (pathname === "/unsynced") {
			const heads = await this.#storage.heads();
			return Response.json({ unsynced: Boolean(heads) && JSON.stringify(heads) !== this.ctx.storage.kv.get("cloudHeads") });
		}
		if (pathname === "/copy") {
			const bytes = await this.#storage.save();
			return bytes ? new Response(bytes) : new Response("no Document", { status: 404 });
		}
		if (pathname === "/adopt" && request.method === "POST") {
			await this.#storage.adopt(new Uint8Array(await request.arrayBuffer()));
			this.#room.reset();
			return new Response(null, { status: 204 });
		}
		if (pathname === "/reset" && request.method === "POST") {
			await this.#forgetCopy(1012, "this Document was rebuilt from the cloud");
			if (this.#document) this.ctx.storage.kv.put("id", this.#document);
			return new Response(null, { status: 204 });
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
			for (const socket of [...this.#callers.keys(), ...this.#syncs.keys()]) socket.close(4404, "this Document was deleted");
			return new Response(null, { status: 204 });
		}
		// The Document left the trash for good: its content goes too.
		if (pathname === "/purge") {
			for (const socket of this.#syncs.keys()) socket.close(4404, "this Document was deleted");
			await this.#forgetCopy(4404, "this Document was deleted");
			this.#document = null;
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
					await this.#repairBareNames().catch((error) => console.error("repairing bare component names", error));
					const viewer = String(message.viewer ?? "anonymous");
					this.#results.attach(socket, DOCUMENT, viewer, message.headless === true, caller.account ?? null);
					await this.#room.connect(socket, { viewer, headless: message.headless === true, viewport: message.viewport, account: username ? { username } : undefined });
				} else if (message.type === "response") {
					this.#results.respond(socket, message);
				} else {
					if (message.type === "view") this.#results.touch(socket);
					await this.#room.receive(socket, username ? authoredBy(username, message) : message);
					if (message.type !== "cursor") this.#scheduleSnapshot(); // a cursor is relayed and nothing more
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

	// Removes the stored copy and everything held in memory for it: open tabs are closed with `code`, the peer link is dropped.
	async #forgetCopy(code, reason) {
		for (const socket of this.#callers.keys()) socket.close(code, reason);
		const peer = this.#peer;
		this.#peer = null;
		if (peer && peer !== "connecting") peer.close(1000, "reset");
		await this.ctx.storage.deleteAlarm();
		// Emptied, not deleteAll: the tables stay, so this object can hold a Document again (one shared again, or rebuilt).
		const { sql, kv } = this.ctx.storage;
		for (const { name } of sql.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'").toArray()) sql.exec(`DELETE FROM "${name}"`);
		for (const [key] of kv.list()) kv.delete(key);
		this.#storage.forget();
		this.#room.reset();
	}

	// Tells the account sync (Local mode with a CLOUD_KEY) that the cloud ended or refused this Document's sync.
	#refused(code) {
		if (!cloudConfigured(this.env) || !this.#document || !this.env.SYNC) return;
		const account = this.env.SYNC.get(this.env.SYNC.idFromName("account"));
		this.ctx.waitUntil(account.refused(this.#document, code).catch(() => {}));
	}

	// Opens the websocket to the peer Worker, if there is one to open and none is open.
	async #followPeer() {
		const peer = cloudPeer(this.env);
		if (!peer || !this.#document) return;
		if (this.#peer === "connecting" && Date.now() - this.#connecting > CONNECT_STALE) this.#peer = null;
		if (this.#peer) return;
		this.#peer = "connecting";
		this.#connecting = Date.now();
		let link = null;
		const retry = (event) => {
			if (this.#peer !== (link ?? "connecting")) return; // reset, or replaced by a newer link, meanwhile
			this.#peer = null;
			if (event?.code === 4404 || event?.code === 4403) return this.#refused(event.code); // the cloud ended it for good: not to be retried blindly
			// An alarm, not a timer: it also wakes an object that went idle, or was restarted, meanwhile.
			this.ctx.storage.getAlarm().then((alarm) => (alarm === null || alarm > Date.now() + PEER_RETRY ? this.ctx.storage.setAlarm(Date.now() + PEER_RETRY) : undefined));
		};
		try {
			// The cloud's address, or (in tests) a service binding to it.
			const response = await cloudFetch(this.env, `/sync?document=${this.#document}`, { headers: { upgrade: "websocket" } });
			const socket = response.webSocket;
			if (!socket) {
				if (response.status === 404 || response.status === 403) {
					this.#peer = null;
					return this.#refused(404); // no such Document there (any more) for this key
				}
				throw new Error(`peer refused: ${response.status}`);
			}
			socket.accept();
			link = socket;
			this.#peer = socket;
			this.#syncOver(socket, { closed: retry, remember: true });
		} catch (error) {
						retry();
		}
	}

	// Runs the sync protocol with the room on the other end of `socket`: messages in are merged, and
	// whatever the room has for the peer, now and after every later change, is sent.
	// `caller` (a peer calling in): with edit false, a message carrying changes is refused (4403) unmerged.
	// `remember`: this socket is the link to the cloud: note the heads the cloud is known to share.
	#syncOver(socket, { caller = null, closed = () => {}, remember = false } = {}) {
		const peer = this.#room.peer();
		let queue = Promise.resolve(); // one thing at a time, in order
		const later = (run) => (queue = queue.then(run).catch(() => {}));
		const pump = async () => {
			for (let message = await peer.generate(); message; message = await peer.generate()) socket.send(message.slice().buffer);
			const heads = remember ? peer.inSync() : null;
			if (heads) this.ctx.storage.kv.put("cloudHeads", JSON.stringify(heads));
		};
		const stop = this.#room.onChange(() => later(pump));
		socket.addEventListener("message", ({ data }) =>
			later(async () => {
				const bytes = new Uint8Array(typeof data.arrayBuffer === "function" ? await data.arrayBuffer() : data); // a Blob or an ArrayBuffer
				if (caller && !caller.canEdit && Automerge.decodeSyncMessage(bytes).changes.length) return socket.close(4403, "you have view access to this Document, not edit");
				await peer.receive(bytes);
				await pump();
			}),
		);
		const close = (event) => {
			stop();
			closed(event);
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
		// Peers syncing with a key: removed closes the sync, view or edit sets whether their changes are taken.
		if (role !== undefined) {
			for (const [socket, caller] of this.#syncs) {
				if (caller.account !== account) continue;
				if (role === "view" || role === "edit") caller.canEdit = role === "edit";
				else socket.close(4404, "your access to this Document was removed");
			}
		}
	}

	#scheduleSnapshot() {
		this.ctx.storage.getAlarm().then((alarm) => alarm ?? this.ctx.storage.setAlarm(Date.now() + SNAPSHOT_EVERY));
	}

	async alarm() {
		await this.#room.snapshotIfChanged();
		const id = this.ctx.storage.kv.get("id");
		if (id) await documentStore(this.env).touch(id);
		await this.#followPeer(); // reconnects a peer that dropped (this alarm may be the retry)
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
