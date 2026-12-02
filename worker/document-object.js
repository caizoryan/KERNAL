// The Document Durable Object: one per Document, a thin adapter over the platform-free Document
// room (room/document-room.js) with the object's SQLite storage and its websockets as Viewers.
// The websocket protocol is the one app/channel.js speaks.
//
// Incoming websockets (tabs on /ws, peers on /sync) hibernate (ADR 0026): the object accepts them with
// ctx.acceptWebSocket and is woken only by a message, an alarm or a request, so an idle object, with tabs or
// peers still connected, is evicted and costs nothing. Who a socket is lives in its attachment (serializeAttachment,
// under 2 KB), not in memory: { kind: "ws" | "sync", account, username, owner, role, signedIn, canEdit, viewer, headless }.
// A woken object (the constructor) puts each tab back into the room from its attachment (room.restore), gets its view
// states back from storage, and starts each peer from a fresh Automerge sync state (heads are exchanged again: correct,
// a little more traffic); the Document itself loads from storage when first needed. Nothing keeps a timer: debounced
// work (snapshot + `updated`, saving view states, idle close of the peer link, its retry) is one alarm for the earliest
// of the `dues` kept in storage.
//
// A tab may send { type: "history", id, position }; only it receives { type: "history", id, position, document }
// or { type: "rejected", id, message }. The live Document and Log are unchanged.
//
// The agent tools reach a Document through this object's methods (Workers RPC): read, apply, undo, log,
// view, views, viewers, getOutputs, screenshot, exportFrame, reloadComponents. Outputs and screenshots are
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
//   POST /share-core        Local: makes the Core versions this Document holds known to the cloud, and the cloud's here (ADR 0036)
//   POST /sync-once         Local: syncs with the cloud's copy once (connect, exchange until both have the same heads or 15 s, close);
//                           { state: "synced" | "live" | "offline" | "timeout" | "refused", code?, unsynced? }
//   POST /reset             forgets this copy and rebuilds it from the cloud (the Account lost edit); body keeps the id
//   GET  /copy              the copy's bytes, and POST /adopt makes bytes this Document's copy (saving offline edits as a new Document)
//   GET  /unsynced          { unsynced: boolean }: the copy holds changes the cloud has not been seen to have (a flag in storage: cheap)
//   GET  /status            { instance, viewers, peers, loaded }: for tests and diagnosis (instance changes when the object was evicted)
//
// On demand (ADR 0026): with a PEER var (the URL of another Worker; a Local server) the object keeps a /sync websocket
// open to that Worker's copy of the same Document only while the Document is open here: a tab is connected, or an agent
// used it in the last SYNC_GRACE_MS (30 s). Then it closes the link and stops retrying. A dropped link is retried by
// alarm with exponential backoff (2 s doubling to 5 min), only while the Document is open. Every other Document is synced
// by the account sync (worker/account-sync.js) with /sync-once when it needs it. With CLOUD_KEY the link sends
// `Authorization: Bearer <key>` (worker/cloud-link.js). When the cloud answers 404 or closes with 4404 the Document is gone
// there, and 4403 means it refused this copy's changes: the account sync is told (or, from /sync-once, answered), and
// decides (drop, or save the copy as a new Document and rebuild). A change made here while the link is down is reported to
// the account sync (`changed`), which syncs it soon.

import { DurableObject } from "cloudflare:workers";
import { createDocumentRoom } from "../room/document-room.js";
import { namedVersionRequest } from "./named-versions.js";
import { HistoryNodeMissing, HistorySchemaMissing, HistorySchemaStale } from "../room/history-restore.js";
import { restoreComponentShape, suppliedShape } from "./history-component-shape.js";
import { StaleHistoryPosition, sameHeads, validExpectedHeads } from "../room/history-precondition.js";
import { createViewerResults } from "../agent/viewer-results.js";
import { createDurableStorage } from "./do-storage.js";
import { access } from "./access.js";
import { documentStore } from "./document-store.js";
import { coreVersions, versionStore } from "./component-versions.js";
import { withHeldComponents, withOwnedCoreNames, repairBareCoreNames } from "../core/component-versions.js";
import { cloudFetch, cloudPeer, cloudConfigured } from "./cloud-link.js";
import * as Automerge from "@automerge/automerge";

const SNAPSHOT_EVERY = 10_000; // ms between snapshots (and bumps of `updated`) of a changed Document
const VIEWS_EVERY = 3_000; // ms before view states are saved
const REQUEST_TIMEOUT = 10_000;
const ONCE_TIMEOUT = 15_000; // ms a one-shot sync may take
const RETRY_FIRST = 2_000; // ms before the first reconnect to a peer that dropped; doubles each time
const RETRY_MAX = 300_000;
const GRACE = 30_000; // ms the link to the cloud stays after the last tab left or the last agent call (env SYNC_GRACE_MS)
const KEEP_VIEWS = 200;
const VIEW_ONLY_MAY = new Set(["subscribe", "response", "view", "cursor", "history"]);
const DOCUMENT = "document"; // what the results service calls this object's one Document

export class DocumentObject extends DurableObject {
	#storage = createDurableStorage(this.ctx.storage.sql, { transactionSync: (run) => this.ctx.storage.transactionSync(run) });
	#sessions = new Map(); // incoming peer socket → its sync session (starts afresh when the object wakes)
	#link = "off"; // the Document's link access, as the Worker last said (kept in storage)
	#dues = {}; // name → when: "snap", "views", "grace", "retry"; one alarm serves the earliest (kept in storage)
	#room = createDocumentRoom({ storage: this.#storage, send: send, accounts: this.env.MODE === "cloud" });
	// Result requests to tabs; no headless fallback.
	#results = createViewerResults({
		documents: { read: () => this.#room.read(), log: () => this.#room.log() },
		views: { get: (_name, viewer) => this.#room.view(viewer), all: () => this.#room.views() },
		timeout: REQUEST_TIMEOUT,
	});
	#document = null; // this Document's id, learnt from the first request that names it
	#peer = null; // the websocket to the peer Worker, or "connecting"
	#connecting = 0; // when the link last started connecting
	#failures = 0; // links that dropped without hearing from the peer, for the backoff
	#holdUntil = 0; // an agent used the Document: it counts as open until then
	#dirty = false; // mirrors storage "dirty": "1" when the copy may hold changes the cloud has not seen
	#instance = null;

	constructor(ctx, env) {
		super(ctx, env);
		const { kv } = ctx.storage;
		this.#document = kv.get("id") ?? null;
		this.#link = kv.get("link") ?? "off";
		this.#dues = JSON.parse(kv.get("dues") ?? "{}");
		this.#dirty = kv.get("dirty") === "1";
		this.#room.onChange(() => {
			this.#scheduleSnapshot();
			this.#markDirty();
		});
		// Woken from hibernation: the sockets that survived are put back from their attachments.
		this.#room.loadViews(JSON.parse(kv.get("views") ?? "{}"));
		for (const socket of ctx.getWebSockets()) {
			const who = socket.deserializeAttachment();
			if (who?.kind === "sync") this.#openSession(socket);
			else if (who?.kind === "ws" && who.viewer !== null && who.viewer !== undefined) this.#restore(socket, who);
		}
	}

	// The agent tools' view of the Document (Workers RPC: methods on the class, not fields).
	read(position) {
		this.#wake();
		return position === undefined ? this.#room.read() : this.#documentAtPosition(position);
	}
	async #documentAtPosition(position) {
		await this.#room.ready();
		return this.#storage.documentAtPosition(position);
	}
	async cloneAtPosition(position, expectedHeads) {
		if (!(await this.#storage.exists())) return null;
		await this.#room.ready();
		let heads;
		try {
			heads = position === undefined ? Automerge.getHeads(this.#storage.copy()) : this.#storage.headsAtPosition(position);
		} catch (error) {
			if (error instanceof RangeError) return { error: error.message };
			throw error;
		}
		if (expectedHeads && !sameHeads(heads, expectedHeads)) return { stale: new StaleHistoryPosition().message };
		const view = Automerge.view(this.#storage.copy(), heads);
		return { heads, bytes: Automerge.save(Automerge.clone(view)) };
	}
	async branchPosition(heads) {
		if (!(await this.#storage.exists())) return null;
		await this.#room.ready();
		return this.#storage.positionOfHeads(heads);
	}
	log() {
		this.#wake();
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
		this.#wake();
		const { latest } = await coreVersions(this.env);
		return this.#room.apply(withHeldComponents(await this.#room.read(), withOwnedCoreNames(transaction, latest), latest));
	}
	// Once per instance: a Document whose nodes name Core components bare (made by an agent before
	// agents' names were owned, or brought from an older server) is repaired in one Transaction, so
	// those nodes run instead of showing as unknown components. Only the finished state is kept.
	#repaired = false;
	async #repairBareNames() {
		if (this.#repaired) return;
		const { latest } = await coreVersions(this.env);
		const operations = repairBareCoreNames(await this.#room.read(), latest);
		if (operations.length) await this.#room.apply({ name: "name components by owner", author: "core", operations });
		this.#repaired = true;
	}
	async undo(author) {
		this.#wake();
		return this.#room.undo(author);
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
	exportFrame(params, account) {
		return this.#results.exportFrame(DOCUMENT, params, account);
	}
	reloadComponents() {
		return this.#results.reloadComponents(DOCUMENT);
	}

	copyForHistoryMerge() {
		return this.#room.copyForHistoryMerge().catch((error) => {
			if (error.message === "no Document") return null;
			throw error;
		});
	}

	async mergeHistory(bytes, { branchId, parentId, branchHeads, direction, accountId, token }) {
		const kv = this.ctx.storage.kv;
		let secret = kv.get("merge-history-secret");
		if (!secret) {
			secret = crypto.getRandomValues(new Uint8Array(32));
			kv.put("merge-history-secret", secret);
		}
		const key = await crypto.subtle.importKey("raw", secret, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
		const sign = async (targetHeads, sourceHeads) => {
			const data = new TextEncoder().encode(JSON.stringify([branchId, parentId, branchHeads, direction, accountId, targetHeads, sourceHeads]));
			const signature = await crypto.subtle.sign("HMAC", key, data);
			return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join("");
		};
		const name = direction === "merge" ? "merge branch" : "update branch";
		try {
			return await this.#room.mergeHistory(bytes, { branchHeads, token, sign }, name);
		} catch (error) {
			if (error.message === "no Document") return { status: 404, message: "no such Document" };
			throw error;
		}
	}
	// For tests and diagnosis: `instance` changes whenever the object was evicted and woke again.
	status() {
		this.#instance ??= crypto.randomUUID();
		return { instance: this.#instance, viewers: this.ctx.getWebSockets("ws").length, peers: this.ctx.getWebSockets("sync").length, linked: Boolean(this.#peer) };
	}

	async fetch(request) {
		const { pathname, searchParams } = new URL(request.url);
		// The Worker says which Document this is, so a change can be reported to the index, and an alarm can reach the peer after a restart with no request.
		const named = searchParams.get("document");
		if (named && named !== this.#document) {
			this.#document = named;
			this.ctx.storage.kv.put("id", named);
		}
		if (pathname === "/status") return Response.json(this.status());
		if (pathname === "/named-versions") {
			this.#wake();
			return namedVersionRequest(request, this.#room, this.#storage);
		}
		if (pathname === "/sync") {
			if (request.headers.get("upgrade") !== "websocket") return new Response("expected a websocket", { status: 426 });
			const { 0: client, 1: server } = new WebSocketPair();
			// Cloud: the Worker has authenticated an API key and says who and whether they may edit; Local: no one asks.
			this.ctx.acceptWebSocket(server, ["sync"]);
			server.serializeAttachment({ kind: "sync", account: request.headers.get("x-account-id"), canEdit: request.headers.get("x-role") !== "view" });
			this.#openSession(server).start();
			return new Response(null, { status: 101, webSocket: client });
		}
		if (pathname === "/sync-once") return Response.json(await this.#syncOnce());
		if (pathname === "/share-core") {
			// The account sync's sweep after the cloud's Core changed (ADR 0036): what it refused before may be deployed now.
			this.#coreRefused.clear();
			await this.#shareCoreVersions();
			return new Response(null, { status: 204 });
		}
		if (pathname === "/unsynced") return Response.json({ unsynced: await this.#unsynced() });
		if (pathname === "/copy") {
			const bytes = await this.#storage.save();
			return bytes ? new Response(bytes) : new Response("no Document", { status: 404 });
		}
		if (pathname === "/adopt" && request.method === "POST") {
			await this.#storage.adopt(new Uint8Array(await request.arrayBuffer()));
			this.#room.reset();
			this.#setDirty(true);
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
		if (pathname === "/restore-history" && request.method === "POST") {
			const body = await request.json().catch(() => null);
			if (!Number.isInteger(body?.position) || body.position < 0) return new Response("invalid Log position", { status: 400 });
			if (body.node !== undefined && (typeof body.node !== "string" || !body.node.length)) return new Response("invalid node", { status: 400 });
			this.#wake();
			try {
				const supplied = suppliedShape(body.schema);
				return Response.json(await this.#room.restoreHistory({
					position: body.position, node: body.node, expectedHeads: validExpectedHeads(body.expectedHeads),
					author: request.headers.get("x-account-username"),
					componentShape: (document, component) => restoreComponentShape(this.env, document, component, supplied),
				}));
			} catch (error) {
				if (error instanceof RangeError) return new Response(error.message, { status: 400 });
				if (error instanceof StaleHistoryPosition || error instanceof HistorySchemaStale) return new Response(error.message, { status: 409 });
				if (error instanceof HistoryNodeMissing || error.message === "no Document") return new Response(error.message, { status: 404 });
				// The browser can read the held version's Schema (after Trust) and send it back.
				if (error instanceof HistorySchemaMissing) return new Response(error.message, { status: 422, headers: { "X-History-Schema-Required": "1" } });
				throw error;
			}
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
			for (const socket of this.ctx.getWebSockets()) socket.close(4404, "this Document was deleted");
			return new Response(null, { status: 204 });
		}
		// The Document left the trash for good: its content goes too.
		if (pathname === "/purge") {
			await this.#forgetCopy(4404, "this Document was deleted");
			this.#document = null;
			return new Response(null, { status: 204 });
		}
		if (request.headers.get("upgrade") !== "websocket") return new Response("expected a websocket", { status: 426 });
		const username = request.headers.get("x-account-username");
		const { 0: client, 1: server } = new WebSocketPair();
		// Cloud: x-account-id (absent when signed out), x-owner, x-role (their own Role, or empty) and x-link say who
		// this is; Access says what they may do, again whenever a Role or the link changes. Local mode sends none: all may.
		const who = { kind: "ws", account: request.headers.get("x-account-id"), username: username ?? null, owner: request.headers.get("x-owner") === "1", role: request.headers.get("x-role") || null, signedIn: Boolean(username), canEdit: true, viewer: null, headless: false };
		if (request.headers.has("x-link")) {
			this.#setLink(request.headers.get("x-link"));
			who.canEdit = this.#mayDo(who).edit;
		}
		this.ctx.acceptWebSocket(server, ["ws"]);
		server.serializeAttachment(who);
		this.#wake();
		return new Response(null, { status: 101, webSocket: client });
	}

	// --- tab and peer sockets (hibernating) ---

	// A message from a socket, which is whoever its attachment says (the Worker authenticated it when it connected).
	async webSocketMessage(socket, data) {
		const who = socket.deserializeAttachment() ?? {};
		if (who.kind === "sync") return (this.#sessions.get(socket) ?? this.#openSession(socket)).receive(data);
		let message = {};
		try {
			message = JSON.parse(data);
			// A Viewer with view only looks around (subscribes, answers, moves its view) but changes nothing.
			if (!who.canEdit && !VIEW_ONLY_MAY.has(message.type)) throw new Error("you have view access to this Document, not edit");
			if (message.type === "subscribe") {
				await this.#room.ready();
				await this.#repairBareNames().catch((error) => console.error("repairing bare component names", error));
				const viewer = String(message.viewer ?? "anonymous").slice(0, 200);
				const headless = message.headless === true;
				socket.serializeAttachment({ ...who, viewer, headless });
				this.#results.attach(socket, DOCUMENT, viewer, headless, who.account ?? null);
				await this.#room.connect(socket, { viewer, headless, viewport: message.viewport, account: who.username ? { username: who.username } : undefined, canEdit: who.canEdit });
			} else if (message.type === "history") {
				const document = await this.#documentAtPosition(message.position);
				// The heads let a later history action prove the position still names this state.
				send(socket, { type: "history", id: message.id, position: message.position, document, heads: this.#storage.headsAtPosition(message.position) });
			} else if (message.type === "response") {
				this.#results.respond(socket, message);
			} else {
				if (message.type === "view") {
					this.#results.touch(socket);
					this.#due("views", VIEWS_EVERY, true);
				}
				await this.#room.receive(socket, who.username ? authoredBy(who.username, message) : message);
			}
		} catch (error) {
			send(socket, { type: "rejected", id: message.type === "history" ? message.id : message.transaction?.id, message: error.message });
		}
	}

	webSocketClose(socket, code, reason) {
		this.#left(socket);
		try {
			socket.close(code >= 1000 && code <= 4999 && ![1004, 1005, 1006, 1015].includes(code) ? code : 1000, reason);
		} catch {
			// already closed
		}
	}

	webSocketError(socket) {
		this.#left(socket);
	}

	// A tab put back into the room after the object woke: it has its Document already, so nothing is sent.
	#restore(socket, who) {
		this.#results.attach(socket, DOCUMENT, who.viewer, who.headless, who.account ?? null);
		this.#room.restore(socket, { viewer: who.viewer, headless: who.headless, username: who.username });
	}

	#left(socket) {
		const session = this.#sessions.get(socket);
		if (session) {
			session.stop();
			this.#sessions.delete(socket);
			return;
		}
		this.#results.detach(socket);
		this.#room.disconnect(socket);
		this.#saveViews();
		if (this.ctx.getWebSockets("ws").some((other) => other !== socket)) return;
		// The last tab left: the link to the cloud stays a little while, then goes (alarm).
		if (cloudPeer(this.env)) this.#hold();
	}

	// --- the object's timers: all one alarm ---

	// Sets due time `name` to now + `after` (`ifAbsent`: keeps one already set); `after` null clears it.
	#due(name, after, ifAbsent = false) {
		if (after === null) delete this.#dues[name];
		else if (!ifAbsent || this.#dues[name] === undefined) this.#dues[name] = Date.now() + after;
		else return;
		this.ctx.storage.kv.put("dues", JSON.stringify(this.#dues));
		this.#rearm();
	}
	#rearm() {
		const times = Object.values(this.#dues);
		if (times.length) void this.ctx.storage.setAlarm(Math.min(...times));
		else void this.ctx.storage.deleteAlarm();
	}
	#scheduleSnapshot() {
		this.#due("snap", SNAPSHOT_EVERY, true);
	}
	#saveViews() {
		this.#due("views", null);
		this.ctx.storage.kv.put("views", JSON.stringify(Object.fromEntries(Object.entries(this.#room.views()).slice(-KEEP_VIEWS))));
	}

	async alarm() {
		const now = Date.now();
		const due = (name) => this.#dues[name] !== undefined && this.#dues[name] <= now;
		if (due("views")) this.#saveViews();
		if (due("snap")) {
			// Only a change to the Document sets this (never a view or a cursor): save it, and bump `updated`, which a Local server compares.
			this.#due("snap", null);
			try {
				await this.#room.snapshotIfChanged(true);
				if (this.#document) await documentStore(this.env).touch(this.#document);
			} catch (error) {
				console.error("snapshot", error);
			}
		}
		if (due("grace")) {
			this.#due("grace", null);
			if (this.#wanted()) {
				if (this.ctx.getWebSockets("ws").length === 0) this.#due("grace", Math.max(0, this.#holdUntil - Date.now()));
			} else this.#closePeer();
		}
		if (due("retry")) {
			this.#due("retry", null);
			await this.#followPeer();
		}
		this.#rearm();
	}

	// Removes the stored copy and everything held in memory for it: open tabs are closed with `code`, the peer link is dropped.
	async #forgetCopy(code, reason) {
		for (const socket of this.ctx.getWebSockets()) socket.close(code, reason);
		const peer = this.#peer;
		this.#peer = null;
		if (peer && peer !== "connecting") peer.close(1000, "reset");
		await this.ctx.storage.deleteAlarm();
		// Emptied, not deleteAll: the tables stay, so this object can hold a Document again (one shared again, or rebuilt).
		const { sql, kv } = this.ctx.storage;
		for (const { name } of sql.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'").toArray()) sql.exec(`DELETE FROM "${name}"`);
		for (const [key] of kv.list()) kv.delete(key);
		this.#dues = {};
		this.#dirty = false;
		this.#failures = 0;
		this.#holdUntil = 0;
		this.#storage.forget();
		this.#room.reset();
	}

	// --- the link to the cloud: only while the Document is open here ---

	// Open here: a tab is connected, or an agent used it lately. On a keyless peer link (PEER without CLOUD_KEY) there is no
	// account sync to push this copy's changes later, so a copy holding changes the peer has not seen keeps its link too.
	#wanted() {
		if (!cloudPeer(this.env) || !this.#document) return false;
		return this.ctx.getWebSockets("ws").length > 0 || Date.now() < this.#holdUntil || (this.#dirty && !this.env.CLOUD_KEY);
	}
	#hold() {
		this.#holdUntil = Math.max(this.#holdUntil, Date.now() + Number(this.env.SYNC_GRACE_MS ?? GRACE));
		this.#due("grace", this.#holdUntil - Date.now());
	}
	// Someone is working on this Document here (a tab connected, an agent called): the link is up, and stays for the grace.
	#wake() {
		if (!cloudPeer(this.env) || !this.#document) return;
		this.#hold();
		this.ctx.waitUntil(this.#followPeer());
	}
	#closePeer() {
		const peer = this.#peer;
		this.#peer = null;
		this.#failures = 0;
		this.#due("retry", null);
		if (peer && peer !== "connecting") peer.close(1000, "not open here");
		if (this.#dirty) this.#report();
	}

	// Tells the account sync (Local mode with a CLOUD_KEY) that the cloud ended or refused this Document's sync.
	#refused(code) {
		if (!cloudConfigured(this.env) || !this.#document || !this.env.SYNC) return;
		const account = this.env.SYNC.get(this.env.SYNC.idFromName("account"));
		this.ctx.waitUntil(account.refused(this.#document, code).catch(() => {}));
	}
	// Tells it this copy holds changes the cloud has not seen, so the next round syncs it.
	#report() {
		if (!cloudConfigured(this.env) || !this.#document || !this.env.SYNC) return;
		const account = this.env.SYNC.get(this.env.SYNC.idFromName("account"));
		this.ctx.waitUntil(account.changed(this.#document).catch(() => {}));
	}

	#setDirty(value) {
		if (this.#dirty === value && this.ctx.storage.kv.get("dirty") !== undefined) return;
		this.#dirty = value;
		this.ctx.storage.kv.put("dirty", value ? "1" : "0");
	}
	// The Document changed: the copy may now hold what the cloud has not seen. Said to the account sync only when no
	// link is up to carry it (a live link settles it by itself).
	#markDirty() {
		const was = this.#dirty;
		this.#setDirty(true);
		if (cloudPeer(this.env) && this.#document) this.ctx.waitUntil(this.#shareCoreVersions());
		if (!was && !(this.#peer && this.#peer !== "connecting")) this.#report();
	}

	// Whether this copy holds changes the cloud has not been seen to have. A copy known to be in step answers from a flag; otherwise
	// its heads are compared with the heads last shared with the cloud (loading it), and the flag is set to the answer.
	async #unsynced() {
		if (this.ctx.storage.kv.get("dirty") === "0") return false;
		const heads = await this.#storage.heads();
		const unsynced = Boolean(heads) && JSON.stringify(heads) !== this.ctx.storage.kv.get("cloudHeads");
		this.#setDirty(unsynced);
		return unsynced;
	}

	// Opens the websocket to the peer Worker, if there is one to open, none is open, and the Document is open here.
	async #followPeer() {
		const peer = cloudPeer(this.env);
		if (!peer || !this.#document || !this.#wanted()) return;
		if (this.#peer === "connecting" && Date.now() - this.#connecting > ONCE_TIMEOUT) this.#peer = null;
		if (this.#peer) return;
		this.#peer = "connecting";
		this.#connecting = Date.now();
		let link = null;
		const retry = (event) => {
			if (this.#peer !== (link ?? "connecting")) return; // reset, closed for idleness, or replaced by a newer link, meanwhile
			this.#peer = null;
			if (event?.code === 4404 || event?.code === 4403) return this.#refused(event.code); // the cloud ended it for good: not to be retried blindly
			if (!this.#wanted()) return this.#dirty && this.#report();
			// An alarm, not a timer; backing off, so a cloud that refuses us (throttled, down) is not hammered.
			this.#failures++;
			this.#due("retry", Math.min(RETRY_MAX, RETRY_FIRST * 2 ** Math.min(this.#failures - 1, 8)));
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
			this.ctx.waitUntil(this.#shareCoreVersions());
			const session = this.#session(socket, { remember: true });
			socket.addEventListener("message", ({ data }) => {
				this.#failures = 0;
				session.receive(data);
			});
			const end = (event) => {
				session.stop();
				retry(event);
			};
			socket.addEventListener("close", end);
			socket.addEventListener("error", end);
			session.start();
		} catch {
			retry();
		}
	}

	// The Core versions this Document holds, made known on both sides (ADR 0036). Each server publishes Core from its own
	// history, so a version held here may be one the cloud never made, though it has the same code, and the other way
	// round: one the cloud lacks is uploaded (it takes it when the files are a Core version of its own), one this server
	// lacks is fetched. An id known on both sides is remembered and not asked about again; one the cloud refuses (Core code
	// it was never deployed with) is asked about again only once this object starts afresh.
	#coreRefused = new Set();
	#sharingCore = null;
	#shareCoreVersions() {
		this.#sharingCore ??= this.#shareCore().catch(() => {}).finally(() => (this.#sharingCore = null));
		return this.#sharingCore;
	}
	async #shareCore() {
		const held = (await this.#room.read())?.components;
		if (!held || typeof held !== "object") return;
		const known = new Set(JSON.parse(this.ctx.storage.kv.get("coreShared") ?? "[]"));
		const store = versionStore(this.env);
		let added = false;
		for (const [component, id] of Object.entries(held)) {
			if (!component.startsWith("core/") || typeof id !== "string" || known.has(id) || this.#coreRefused.has(id)) continue;
			const record = await store.version(id);
			if (record) {
				if (!(await cloudFetch(this.env, `/api/versions/${id}`)).ok) {
					const files = {};
					for (const path of Object.keys(record.files)) files[path] = await store.file(id, path);
					const sent = await cloudFetch(this.env, "/api/library/versions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ record, files }) });
					if (!sent.ok) {
						if (sent.status === 403) this.#coreRefused.add(id);
						continue;
					}
				}
			} else {
				const got = await cloudFetch(this.env, `/api/library/versions/${id}`);
				if (!got.ok) continue;
				const { record: theirs, files } = await got.json();
				await store.importVersion(theirs, files);
			}
			known.add(id);
			added = true;
		}
		if (added) this.ctx.storage.kv.put("coreShared", JSON.stringify([...known]));
	}

	// Syncs once with the cloud's copy, then lets go: connect, exchange messages until the other copy has the same heads
	// as this one (or ONCE_TIMEOUT), close. The account sync does this for every Document that needs it and is not open here.
	async #syncOnce() {
		if (!cloudPeer(this.env) || !this.#document) return { state: "off" };
		if (this.#peer && this.#peer !== "connecting") return { state: "live", unsynced: await this.#unsynced() };
		await this.#shareCoreVersions();
		let response;
		try {
			response = await cloudFetch(this.env, `/sync?document=${this.#document}`, { headers: { upgrade: "websocket" } });
		} catch {
			return { state: "offline" };
		}
		const socket = response.webSocket;
		if (!socket) return response.status === 404 || response.status === 403 ? { state: "refused", code: 404 } : { state: "offline", status: response.status };
		socket.accept();
		return new Promise((resolve) => {
			let session = null;
			let timer = null;
			let finished = false;
			const finish = (result) => {
				if (finished) return;
				finished = true;
				clearTimeout(timer);
				session?.stop();
				try {
					socket.close(1000, "synced once");
				} catch {
					// already closed
				}
				resolve(result);
			};
			timer = setTimeout(() => finish({ state: "timeout" }), ONCE_TIMEOUT);
			session = this.#session(socket, {
				remember: true,
				// Both copies hold the same heads: nothing more to say either way.
				after: async (bytes) => {
					const theirs = Automerge.decodeSyncMessage(bytes).heads;
					const mine = (await this.#storage.heads()) ?? [];
					if (theirs.length !== mine.length || !theirs.every((head) => mine.includes(head))) return;
					if (mine.length) this.ctx.storage.kv.put("cloudHeads", JSON.stringify(mine));
					this.#setDirty(false);
					finish({ state: "synced", unsynced: false });
				},
			});
			socket.addEventListener("message", ({ data }) => session.receive(data));
			const end = (event) => finish(event?.code === 4403 || event?.code === 4404 ? { state: "refused", code: event.code } : { state: "offline" });
			socket.addEventListener("close", end);
			socket.addEventListener("error", end);
			session.start();
		});
	}

	// A sync session with the room on the other end of `socket`: messages in are merged, and whatever the room has for the peer,
	// now and after every later change, is sent (`start` sends the first). It starts from a fresh Automerge sync state.
	// `canEdit()` (a peer calling in): false, and a message carrying changes is refused (4403) unmerged.
	// `remember`: this socket is the link to the cloud: note the heads the cloud is known to share. `after(bytes)` runs once a message is handled.
	#session(socket, { canEdit = () => true, remember = false, after = null } = {}) {
		const peer = this.#room.peer();
		let queue = Promise.resolve(); // one thing at a time, in order
		const later = (run) => (queue = queue.then(run).catch(() => {}));
		const pump = async () => {
			for (let message = await peer.generate(); message; message = await peer.generate()) socket.send(message.slice().buffer);
			const heads = remember ? peer.inSync() : null;
			if (heads) {
				this.ctx.storage.kv.put("cloudHeads", JSON.stringify(heads));
				this.#setDirty(false);
			}
		};
		const stop = this.#room.onChange(() => later(pump));
		return {
			start: () => later(pump),
			stop,
			receive: (data) =>
				later(async () => {
					const bytes = new Uint8Array(typeof data.arrayBuffer === "function" ? await data.arrayBuffer() : data); // a Blob or an ArrayBuffer
					if (!canEdit() && Automerge.decodeSyncMessage(bytes).changes.length) return socket.close(4403, "you have view access to this Document, not edit");
					await peer.receive(bytes);
					await pump();
					await after?.(bytes);
				}),
		};
	}

	// A session for an incoming peer socket (cloud: an API key; Local: no one asks), who may edit being read from its attachment each time.
	#openSession(socket) {
		const session = this.#session(socket, { canEdit: () => socket.deserializeAttachment()?.canEdit !== false });
		this.#sessions.set(socket, session);
		return session;
	}

	#mayDo({ owner, role, signedIn }) {
		return access({ owner, role, link: this.#link, signedIn });
	}
	#setLink(link) {
		if (link === this.#link && this.ctx.storage.kv.get("link") !== undefined) return;
		this.#link = link;
		this.ctx.storage.kv.put("link", link);
	}

	// Each open connection follows Access at once: one that may no longer view is closed, one that may
	// no longer edit stops its edits, one that may now edit is allowed them. Link access reaches signed-out
	// visitors as well as Accounts without a Role. (The Owner never has a Role, so is never named by one.)
	#accessChanged({ account, role, link }) {
		if (link) this.#setLink(link);
		for (const socket of this.ctx.getWebSockets()) {
			const who = socket.deserializeAttachment();
			if (!who) continue;
			if (who.kind === "ws") {
				if (role !== undefined && who.account === account) who.role = role;
				else if (role !== undefined) continue;
				const may = this.#mayDo(who);
				if (!may.view) socket.close(4403, "your access to this Document was removed");
				else {
				socket.serializeAttachment({ ...who, canEdit: may.edit });
				if (who.canEdit !== may.edit) send(socket, { type: "access", canEdit: may.edit });
			}
			} else if (role !== undefined && who.account === account) {
				// Peers syncing with a key: removed closes the sync, view or edit sets whether their changes are taken.
				if (role === "view" || role === "edit") socket.serializeAttachment({ ...who, canEdit: role === "edit" });
				else socket.close(4404, "your access to this Document was removed");
			}
		}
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
