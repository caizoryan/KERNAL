// One Durable Object per Document: its Automerge copy (server/document-engine.js) saved in DO SQLite,
// and the live room over hibernating WebSockets. The Worker calls the RPC methods directly; only the
// `/ws` upgrade goes through fetch.
//
// WebSocket messages from a browser tab:
//   { type: "transaction", transaction: { id?, name, operations, rename? } }   commit as the tab's Account
//   { type: "undo" }                       revert the Account's latest not-yet-undone Transaction
//   { type: "view", view }                 this tab's View state (graph/tune, filters, selection, pan, zoom)
//   { type: "cursor", at }                 pointer in Board coordinates ({ x, y }), or null when it left
//   { type: "follow", account }            follow that Account's camera; null to stop
//   { type: "response", id, result?, error? }   answer to a "request"
// Messages sent to a tab:
//   { type: "document", document, log, position, canEdit }    on connect (`log`: the latest entries)
//   { type: "view", view }                 on connect: the tab's last View state, or null
//   { type: "transaction", entry, id? }    every committed Transaction and undo, to every tab (`id`: the sender's)
//   { type: "presence", people }           [{ account, name, selection }], one per Account, when that changes
//   { type: "cursor", viewer, account, name, at }   another tab's pointer, relayed and never kept
//   { type: "camera", account, camera }    a followed Account's { pan, zoom }
//   { type: "access", canEdit }          this tab's right to edit changed (a closed socket, code 4403, means no access)
//   { type: "rejected", id?, message }     to the sender of a message that failed
//   { type: "request", id, method, params }  a viewer RPC (getOutputs, screenshot, exportFrame): answer with "response"

import { DurableObject } from "cloudflare:workers";
import { createDocumentEngine } from "./document-engine.js";
import { renameInView } from "../engine/view-state.js";

const PART = 1_000_000; // a DO SQLite row holds at most 2 MB
const COMPACT_AFTER = 50; // incremental chunks before the copy is saved whole again
const RECENT = 20;
const ANSWER_WITHIN = 15_000;

const bytesOf = (parts) => {
	const out = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
	let at = 0;
	for (const part of parts) {
		out.set(new Uint8Array(part), at);
		at += part.byteLength;
	}
	return out;
};

const viewKey = (account, viewer) => `${account}\0${viewer}`;

export class DocumentObject extends DurableObject {
	#engine = null;
	#views = null; // `account\0viewer` -> View state: a tab's id is the client's, so it is only ever read with its Account's. Kept in SQL too, to survive hibernation
	#requests = new Map(); // id -> { ws, resolve, reject } of viewer RPCs waiting for a tab
	#announced = ""; // the presence last sent
	#touched = 0;
	#seq = 0;
	#chunks = 0;

	constructor(ctx, env) {
		super(ctx, env);
		ctx.storage.sql.exec("create table if not exists chunks (seq integer not null, part integer not null, bytes blob not null, primary key (seq, part))");
		ctx.storage.sql.exec("create table if not exists views (viewer text primary key, view text not null)");
	}

	// Storage: chunk 0 is a whole copy, each later chunk the changes of one commit; a long run of them is compacted.
	#load() {
		if (this.#engine) return this.#engine;
		const groups = new Map();
		for (const { seq, bytes } of this.ctx.storage.sql.exec("select seq, bytes from chunks order by seq, part")) groups.set(seq, [...(groups.get(seq) ?? []), bytes]);
		if (!groups.size) throw new Error("no Document");
		const [base, ...changes] = [...groups.values()].map(bytesOf);
		this.#seq = Math.max(...groups.keys());
		this.#chunks = changes.length;
		return (this.#engine = createDocumentEngine({ base, changes }));
	}

	#store(seq, bytes) {
		for (let part = 0; part * PART < bytes.length; part++) this.ctx.storage.sql.exec("insert into chunks values (?, ?, ?)", seq, part, bytes.slice(part * PART, (part + 1) * PART));
	}

	// Stores what the engine has not yet stored. If the write fails, nothing is claimed saved: the
	// in-memory copy is dropped (the next use reloads what is really stored) and the commit is rejected.
	#persist() {
		const bytes = this.#engine.unsaved();
		if (!bytes) return;
		try {
			const compact = this.#chunks + 1 > COMPACT_AFTER;
			const seq = compact ? 0 : this.#seq + 1;
			this.ctx.storage.transactionSync(() => {
				if (compact) {
					this.ctx.storage.sql.exec("delete from chunks");
					this.#store(0, this.#engine.save());
				} else this.#store(seq, bytes);
			});
			this.#seq = seq;
			this.#chunks = compact ? 0 : this.#chunks + 1;
			this.#engine.markSaved();
		} catch (error) {
			this.#engine = null;
			throw new Error(`the Document could not be saved: ${error.message}`);
		}
	}

	// Commits through `run(engine)` (which validates before it writes), saves it, and tells every tab. Once it is
	// saved it is accepted: what follows may fail without undoing that.
	#commit(run, id) {
		const entry = run(this.#load());
		this.#persist();
		try {
			if (entry.rename) {
				for (const [key, view] of this.#viewStates()) this.#setView(key, renameInView(view, entry.rename.from, entry.rename.to));
				this.#announce(true);
			}
		} catch {
			// View state is only a convenience
		}
		this.#broadcast({ type: "transaction", entry, ...(id !== undefined && { id }) });
		this.#touch();
		return entry;
	}

	// Lets the Document list show when a Document last changed, at most every few seconds.
	#touch() {
		const now = Date.now();
		if (now - this.#touched < 5000 || !this.ctx.id.name) return;
		this.#touched = now;
		this.ctx.waitUntil(this.env.DB.prepare("update documents set updated = ? where id = ?").bind(new Date(now).toISOString(), this.ctx.id.name).run().catch(() => {}));
	}

	// RPC: called by the Worker, which has already checked the caller's role.
	create() {
		if (this.ctx.storage.sql.exec("select 1 from chunks limit 1").toArray().length) throw new Error("Document exists");
		this.#engine = createDocumentEngine();
		this.#store((this.#seq = 0), this.#engine.save());
		this.#chunks = 0;
	}
	apply(transaction, account) {
		return this.#commit((engine) => engine.commit(transaction, account));
	}
	undo(account) {
		return this.#commit((engine) => engine.undo(account));
	}
	read() {
		const engine = this.#load();
		return { document: engine.document(), log: engine.log().slice(-RECENT), position: engine.log().length };
	}
	view(account, viewer) {
		return this.#viewStates().get(viewKey(account, viewer)) ?? null;
	}
	// The Worker calls this when an Account's Role or the link access changed: `canEdit` true or false for what it may do
	// now, or null for no access any more, which closes its tabs.
	access(account, canEdit) {
		for (const ws of this.ctx.getWebSockets()) {
			const tab = ws.deserializeAttachment();
			if (tab.account !== account) continue;
			if (canEdit === null) ws.close(4403, "no access");
			else if (tab.canEdit !== canEdit) {
				ws.serializeAttachment({ ...tab, canEdit });
				this.#send(ws, { type: "access", canEdit });
			}
		}
	}
	viewers() {
		return this.ctx.getWebSockets().map((ws) => ws.deserializeAttachment());
	}
	getOutputs(account, params) {
		return this.#ask(account, "getOutputs", params);
	}
	screenshot(account, params) {
		return this.#ask(account, "screenshot", params);
	}
	exportFrame(account, params) {
		return this.#ask(account, "exportFrame", params);
	}

	// The WebSocket upgrade. The Worker has authenticated it and says who the tab is in `x-viewer`.
	fetch(request) {
		let engine;
		try {
			engine = this.#load();
		} catch {
			return new Response("no Document", { status: 404 });
		}
		const { viewer, account, name, canEdit } = JSON.parse(request.headers.get("x-viewer"));
		const { 0: client, 1: server } = new WebSocketPair();
		this.ctx.acceptWebSocket(server);
		server.serializeAttachment({ viewer, account, name, canEdit, following: null });
		this.#send(server, { type: "document", document: engine.document(), log: engine.log().slice(-RECENT), position: engine.log().length, canEdit });
		this.#send(server, { type: "view", view: this.view(account, viewer) });
		this.#announce(true);
		return new Response(null, { status: 101, webSocket: client });
	}

	webSocketMessage(ws, raw) {
		const tab = ws.deserializeAttachment();
		let message;
		try {
			message = JSON.parse(raw);
			const write = (run) => {
				if (!tab.canEdit) throw new Error("this Document is view-only for you");
				this.#commit(run, message.transaction?.id);
			};
			if (message.type === "transaction") write((engine) => engine.commit(message.transaction, tab.account));
			else if (message.type === "undo") write((engine) => engine.undo(tab.account));
			else if (message.type === "view") this.#viewChanged(ws, tab, message.view);
			else if (message.type === "cursor") this.#relayCursor(ws, tab, message.at);
			else if (message.type === "follow") this.#follow(ws, tab, message.account);
			else if (message.type === "response") this.#answer(ws, message);
		} catch (error) {
			this.#send(ws, { type: "rejected", id: message?.transaction?.id, message: error.message });
		}
	}

	webSocketClose(ws) {
		this.#left(ws);
	}
	webSocketError(ws) {
		this.#left(ws);
	}

	#left(closing) {
		const tab = closing.deserializeAttachment();
		this.#relayCursor(closing, tab, null);
		for (const [id, request] of this.#requests) {
			if (request.ws !== closing) continue;
			this.#requests.delete(id);
			request.reject(new Error("the viewer disconnected"));
		}
		this.#announce(true, closing);
	}

	#viewStates() {
		if (!this.#views) this.#views = new Map(this.ctx.storage.sql.exec("select viewer, view from views").toArray().map((row) => [row.viewer, JSON.parse(row.view)]));
		return this.#views;
	}
	#setView(key, view) {
		this.#viewStates().set(key, view);
		this.ctx.storage.sql.exec("insert or replace into views values (?, ?)", key, JSON.stringify(view));
	}

	#viewChanged(ws, tab, view) {
		if (view === null || typeof view !== "object") throw new Error("a view must be an object");
		this.#setView(viewKey(tab.account, tab.viewer), view);
		this.#announce();
		for (const other of this.ctx.getWebSockets()) {
			if (other !== ws && other.deserializeAttachment().following === tab.account) this.#send(other, { type: "camera", account: tab.account, camera: { pan: view.pan, zoom: view.zoom } });
		}
	}

	#follow(ws, tab, account) {
		ws.serializeAttachment({ ...tab, following: typeof account === "string" ? account : null });
		if (typeof account !== "string") return;
		const view = this.viewers().filter((other) => other.account === account).map((other) => this.view(account, other.viewer)).find((candidate) => candidate?.pan);
		if (view) this.#send(ws, { type: "camera", account, camera: { pan: view.pan, zoom: view.zoom } });
	}

	#relayCursor(from, tab, at) {
		const valid = at && Number.isFinite(at.x) && Number.isFinite(at.y) ? { x: at.x, y: at.y } : null;
		this.#broadcast({ type: "cursor", viewer: tab.viewer, account: tab.account, name: tab.name, at: valid }, from);
	}

	// One entry per Account: the selections of all its tabs joined. Sent only when it changed, or when `force`d.
	#announce(force = false, leaving) {
		const byAccount = new Map();
		for (const ws of this.ctx.getWebSockets()) {
			if (ws === leaving) continue;
			const { viewer, account, name } = ws.deserializeAttachment();
			const person = byAccount.get(account) ?? { account, name, selection: { nodes: [], edges: [] } };
			const selection = this.view(account, viewer)?.selection ?? {};
			for (const kind of ["nodes", "edges"]) person.selection[kind] = [...new Set([...person.selection[kind], ...(selection[kind] ?? [])])];
			byAccount.set(account, person);
		}
		const people = [...byAccount.values()].sort((a, b) => (a.name < b.name ? -1 : 1));
		const text = JSON.stringify(people);
		if (text === this.#announced && !force) return;
		this.#announced = text;
		this.#broadcast({ type: "presence", people }, leaving);
	}
	// A viewer RPC goes to one browser tab of the same Account (ADR 0014: nothing answers it headlessly).
	#ask(account, method, params) {
		const ws = this.ctx.getWebSockets().find((candidate) => candidate.deserializeAttachment().account === account);
		if (!ws) return Promise.reject(new Error("no viewer connected: open this Document in a browser tab"));
		const id = crypto.randomUUID();
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => {
				this.#requests.delete(id);
				reject(new Error(`the viewer did not answer ${method}`));
			}, ANSWER_WITHIN);
			this.#requests.set(id, { ws, resolve: (value) => (clearTimeout(timer), resolve(value)), reject: (error) => (clearTimeout(timer), reject(error)) });
			this.#send(ws, { type: "request", id, method, params });
		});
	}
	#answer(ws, { id, result, error }) {
		const request = this.#requests.get(id);
		if (request?.ws !== ws) return;
		this.#requests.delete(id);
		if (error) request.reject(new Error(String(error)));
		else request.resolve(result);
	}

	#send(ws, message) {
		try {
			ws.send(JSON.stringify(message));
		} catch {
			// the tab is already gone
		}
	}
	#broadcast(message, except) {
		for (const ws of this.ctx.getWebSockets()) if (ws !== except) this.#send(ws, message);
	}
}
