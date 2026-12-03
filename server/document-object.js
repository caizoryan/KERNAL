// One Durable Object per Document: its Automerge copy (server/document-engine.js) saved in DO SQLite,
// and the live room over hibernating WebSockets. The Worker calls the RPC methods directly; only the
// `/ws` upgrade goes through fetch.
//
// WebSocket messages from a browser tab:
//   { type: "transaction", transaction: { id?, name, operations, rename? } }   commit as the tab's Account
//   { type: "undo" }                       revert the Account's latest not-yet-undone Transaction
//   { type: "redo" }                       revert the Account's latest undo, unless a Transaction of its own came since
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
import { isVersionId } from "./versions.js";
import { renameInView } from "../engine/view-state.js";
import { cloudFetch, configured } from "./cloud.js";
import { cloudDocument, copyDivergence, exchangeSnapshot, localRow, noteHeads, noteSync, recoverRefusal, sameHeads } from "./sync-documents.js";
import { createPeer } from "./document-peer.js";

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
	#headWrite = Promise.resolve();
	#peers = new WeakMap();
	#remote = null;
	#connecting = false;
	#retry = null;
	#delay = 1000;
	#once = null;
	#recovering = null;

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
		if (this.#recovering) throw new Error("the Document is being recovered");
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
		this.#pumpPeers();
		return entry;
	}

	// Lets the Document list show when a Document last changed, at most every few seconds.
	#touch() {
		const now = Date.now();
		const id = this.ctx.id.name;
		if (!id) return;
		const updated = now - this.#touched < 5000 ? null : new Date(now).toISOString();
		if (updated) this.#touched = now;
		const heads = JSON.stringify(this.#load().heads());
		this.#headWrite = this.#headWrite.catch(() => {}).then(() =>
			this.env.DB.prepare("update documents set heads = ?, updated = coalesce(?, updated) where id = ?").bind(heads, updated, id).run());
		this.ctx.waitUntil(this.#headWrite.catch(() => {}));
	}

	// RPC: called by the Worker, which has already checked the caller's role.
	create(base) {
		if (this.ctx.storage.sql.exec("select 1 from chunks limit 1").toArray().length) throw new Error("Document exists");
		this.#engine = createDocumentEngine({ base });
		this.#store((this.#seq = 0), this.#engine.save());
		this.#chunks = 0;
		return this.#engine.heads();
	}
	async apply(transaction, account) {
		const entry = this.#commit((engine) => engine.commit(transaction, account));
		await this.#headWrite.catch(() => {});
		return entry;
	}
	async undo(account) {
		const entry = this.#commit((engine) => engine.undo(account));
		await this.#headWrite.catch(() => {});
		return entry;
	}
	read() {
		const engine = this.#load();
		return { document: engine.document(), log: engine.log().slice(-RECENT), position: engine.log().length };
	}
	history(position) {
		const engine = this.#load();
		if (position === undefined) return { log: engine.log(), position: engine.log().length, namedVersions: engine.document().namedVersions ?? {} };
		return engine.at(position);
	}
	versionIds() {
		const engine = this.#load();
		const ids = new Set(Object.values(engine.document().components));
		const add = (operations) => {
			for (const { path, value } of operations ?? []) {
				if (path[0] === "components" && path.length === 2 && isVersionId(value)) ids.add(value);
			}
		};
		for (const entry of engine.log()) {
			add(entry.operations);
			add(entry.inverse);
		}
		return [...ids].filter(isVersionId);
	}

	branch(position) {
		const engine = this.#load();
		return engine.branch(position ?? engine.log().length);
	}
	bookmark(name, position, account) {
		return this.#commit((engine) => engine.bookmark(name, position, account, crypto.randomUUID()));
	}
	restore(position, account, node, manifest, expected) {
		let dropped;
		this.#commit((engine) => {
			if (expected !== undefined && engine.heads().join() !== expected) throw new Error("the Document changed; try Restore again");
			const result = engine.restore(position, account, node, manifest);
			dropped = result.dropped;
			return result.entry;
		});
		return { dropped };
	}
	heads() {
		return this.#load().heads();
	}
	snapshot() {
		return this.#load().save();
	}
	merge(bytes, branchHeads, token) {
		const result = this.#load().merge(bytes, branchHeads, token);
		if (token !== undefined) this.#publishSnapshot();
		return result;
	}
	#publishSnapshot() {
		this.#persist();
		this.#broadcast({ type: "sync", ...this.read() });
		this.#touch();
		this.#pumpPeers();
	}

	initializeSync(bytes) {
		if (this.ctx.storage.sql.exec("select 1 from chunks limit 1").toArray().length) return this.heads();
		const engine = createDocumentEngine({ base: bytes });
		engine.validateCopy();
		return this.create(bytes);
	}

	async syncOnce({ name, branchedFrom }) {
		if (this.#once) return this.#once;
		this.#once = (async () => {
			const before = this.heads();
			const bytes = await exchangeSnapshot(this.env, this.ctx.id.name, this.snapshot(), name, branchedFrom);
			const remote = createDocumentEngine({ base: bytes });
			const remoteHeads = remote.heads();
			await this.mergeSync(bytes);
			return { remoteHeads, pulled: !sameHeads(before, this.heads()) };
		})();
		try { return await this.#once; }
		finally { this.#once = null; }
	}

	async mergeSync(bytes, author) {
		if (this.#load().mergeSync(bytes, author)) this.#publishSnapshot();
		await this.#headWrite.catch(() => {});
		return this.snapshot();
	}

	async recoverSync(bytes, agreed, row) {
		if (this.#recovering) return this.#recovering;
		this.#recovering = this.#recover(bytes, agreed, row);
		try { return await this.#recovering; }
		finally { this.#recovering = null; }
	}

	async #recover(bytes, agreed, row) {
		// Freeze browser edits through the copy-and-replace boundary. Existing local changes must reach the fork first.
		const remote = bytes && createDocumentEngine({ base: bytes });
		remote?.validateCopy();
		for (const { account } of this.viewers()) this.access(account, false);
		let fork;
		const ours = this.heads();
		if (remote ? !remote.hasHeads(ours) : !agreed || !sameHeads(ours, agreed)) {
			fork = await copyDivergence(this.env, row, this.snapshot());
			this.#broadcast({ type: "sync-notice", message: `Saved local edits as ${fork.name}.`, copy: fork.id });
		}
		if (!remote) {
			for (const { account } of this.viewers()) this.access(account, null);
			return { fork, heads: ours };
		}
		this.ctx.storage.transactionSync(() => {
			this.ctx.storage.sql.exec("delete from chunks");
			this.#store(0, remote.save());
		});
		this.#engine = remote;
		this.#seq = 0;
		this.#chunks = 0;
		this.#publishSnapshot();
		await this.#headWrite;
		return { fork, heads: this.heads() };
	}

	connectedAccounts() {
		return [...new Set(this.ctx.getWebSockets().map((ws) => ws.deserializeAttachment().account))];
	}

	#syncPeer(ws) {
		if (!this.#peers.has(ws)) {
			const tab = ws.deserializeAttachment();
			this.#peers.set(ws, createPeer({
				ws, cloud: true, engine: () => this.#load(), author: tab.account, canEdit: () => ws.deserializeAttachment().canEdit,
				changed: () => this.#publishSnapshot(),
			}));
		}
		return this.#peers.get(ws);
	}

	#pumpPeers() {
		for (const ws of this.ctx.getWebSockets("sync")) this.#syncPeer(ws).pump();
		this.#remote?.peer.pump();
	}

	#retryCloud() {
		if (this.#retry || !this.ctx.getWebSockets("viewer").some((ws) => ws.readyState === WebSocket.OPEN)) return;
		this.#retry = setTimeout(() => {
			this.#retry = null;
			this.ctx.waitUntil(this.#connectCloud());
		}, this.#delay);
		this.#delay = Math.min(this.#delay * 2, 30_000);
	}

	async #connectCloud() {
		if (this.#remote || this.#connecting) return;
		this.#connecting = true;
		const id = this.ctx.id.name;
		try {
			const response = await cloudFetch(this.env, `/sync/${encodeURIComponent(id)}`, { headers: { upgrade: "websocket" } });
			const ws = response.webSocket;
			if (!ws) {
				if ([403, 404].includes(response.status)) await this.#checkCloudAccess();
				else this.#retryCloud();
				return;
			}
			ws.binaryType = "arraybuffer";
			ws.accept();
			this.#delay = 1000;
			const peer = createPeer({
				ws, engine: () => this.#load(), canEdit: () => true, changed: () => this.#publishSnapshot(),
				agreed: (heads) => this.ctx.waitUntil(noteHeads(this.env, id, heads)),
			});
			this.#remote = { ws, peer };
			ws.addEventListener("message", ({ data }) => {
				try { peer.receive(data); }
				catch (error) { console.error("Local Document sync", error.message); ws.close(1011, "sync error"); }
			});
			ws.addEventListener("close", ({ code }) => {
				this.#remote = null;
				if (code === 4403) this.ctx.waitUntil(this.#checkCloudAccess().finally(() => this.#retryCloud()));
				else this.#retryCloud();
			});
			ws.addEventListener("error", () => { this.#remote = null; this.#retryCloud(); });
			peer.pump();
		} catch {
			this.#retryCloud();
		} finally {
			this.#connecting = false;
		}
	}

	async #checkCloudAccess() {
		const id = this.ctx.id.name;
		const row = await localRow(this.env, id);
		if (!row || row.deleted_at) return;
		const remote = await cloudDocument(this.env, id);
		if ((!remote || remote.role === "view") && row.syncRole) {
			await recoverRefusal(this.env, row, remote, this);
			return;
		}
		if (!remote && !row.syncRole) {
			const result = await this.syncOnce({ name: row.name, branchedFrom: row.branched_from });
			await noteSync(this.env, id, { role: "owner", owner: row.ownerName }, result.remoteHeads);
		}
		this.#retryCloud();
	}

	view(account, viewer) {
		return this.#viewStates().get(viewKey(account, viewer)) ?? null;
	}
	// The Worker calls this when an Account's Role or the link access changed: `canEdit` true or false for what it may do
	// now, or null for no access any more, which closes its tabs.
	access(account, canEdit, peerEdit = canEdit) {
		for (const ws of this.ctx.getWebSockets()) {
			const tab = ws.deserializeAttachment();
			if (tab.account !== account) continue;
			if (tab.peer) {
				if (tab.canEdit !== peerEdit) ws.close(4403, "access changed");
				continue;
			}
			if (canEdit === null) ws.close(4403, "no access");
			else if (tab.canEdit !== canEdit) {
				ws.serializeAttachment({ ...tab, canEdit });
				this.#send(ws, { type: "access", canEdit });
			}
		}
	}
	viewers() {
		return this.ctx.getWebSockets("viewer").map((ws) => ws.deserializeAttachment());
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
		const peer = request.headers.get("x-peer");
		if (peer) {
			const { 0: client, 1: server } = new WebSocketPair();
			this.ctx.acceptWebSocket(server, ["sync"]);
			server.serializeAttachment({ ...JSON.parse(peer), peer: true });
			this.#syncPeer(server).pump();
			return new Response(null, { status: 101, webSocket: client });
		}
		const { viewer, account, name, author, canEdit } = JSON.parse(request.headers.get("x-viewer"));
		const { 0: client, 1: server } = new WebSocketPair();
		this.ctx.acceptWebSocket(server, ["viewer"]);
		server.serializeAttachment({ viewer, account, name, author, canEdit, following: null });
		this.#send(server, { type: "document", document: engine.document(), log: engine.log().slice(-RECENT), position: engine.log().length, canEdit });
		this.#send(server, { type: "view", view: this.view(account, viewer) });
		this.#announce(true);
		if (configured(this.env)) this.ctx.waitUntil(this.#connectCloud());
		return new Response(null, { status: 101, webSocket: client });
	}

	webSocketMessage(ws, raw) {
		const tab = ws.deserializeAttachment();
		if (tab.peer) {
			try { this.#syncPeer(ws).receive(raw); }
			catch (error) { console.error("Cloud Document sync", error.message); ws.close(4403, "the cloud refused those changes"); }
			return;
		}
		let message;
		try {
			message = JSON.parse(raw);
			const write = (run) => {
				if (!tab.canEdit) throw new Error("this Document is view-only for you");
				this.#commit(run, message.transaction?.id);
			};
			if (message.type === "transaction") write((engine) => engine.commit(message.transaction, tab.author ?? tab.account));
			else if (message.type === "undo") write((engine) => engine.undo(tab.author ?? tab.account));
			else if (message.type === "redo") write((engine) => engine.redo(tab.author ?? tab.account));
			else if (message.type === "view") this.#viewChanged(ws, tab, message.view);
			else if (message.type === "cursor") this.#relayCursor(ws, tab, message.at);
			else if (message.type === "follow") this.#follow(ws, tab, message.account);
			else if (message.type === "response") this.#answer(ws, message);
		} catch (error) {
			this.#send(ws, { type: "rejected", id: message?.transaction?.id, message: error.message });
		}
	}

	webSocketClose(ws) {
		if (!ws.deserializeAttachment().peer) this.#left(ws);
	}
	webSocketError(ws) {
		if (!ws.deserializeAttachment().peer) this.#left(ws);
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
		if (!this.ctx.getWebSockets("viewer").some((ws) => ws !== closing && ws.readyState === WebSocket.OPEN)) {
			clearTimeout(this.#retry);
			this.#retry = null;
			this.#remote?.ws.close(1000, "no local Viewer");
		}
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
		for (const other of this.ctx.getWebSockets("viewer")) {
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
		for (const ws of this.ctx.getWebSockets("viewer")) {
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
		const ws = this.ctx.getWebSockets("viewer").find((candidate) => {
			const tab = candidate.deserializeAttachment();
			return tab.account === account && (params?.viewer === undefined || params.viewer === tab.viewer);
		});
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
		for (const ws of this.ctx.getWebSockets("viewer")) if (ws !== except) this.#send(ws, message);
	}
}
