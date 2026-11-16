// The Local server syncs your Account (ADR 0022). One Durable Object per Local server (Local mode with
// CLOUD_URL and CLOUD_KEY, worker/cloud-link.js) that, every few seconds and whenever the Worker is used:
//
//   - asks the cloud, with the API key, which Documents the Account owns (/api/documents/details) and which are shared
//     with it (/api/documents/shared), and makes each owned one known here by its id and name;
//   - starts each Document's own sync (worker/document-object.js, a /sync websocket to the cloud, edits merging both ways);
//   - registers a Document made here (offline) in the cloud under its own id (POST /api/documents { id, name }), after which
//     it syncs like the rest;
//   - drops a copy the cloud no longer lists (deleted, or access removed) and one whose sync answers 404 / closes 4404;
//   - when the cloud refuses a copy's changes (4403: the Account lost edit) or the Document was deleted while this copy held
//     changes the cloud never saw, saves the copy as a new Document named "<name> (offline copy)" first, rebuilds the original
//     from the cloud (or drops it, if it was deleted), and leaves a notice for the person.
//
// A Document shared with the Account is synced only once opened here (open(), called when a tab asks for it), and dropped
// the same way when access is removed. Names come from the cloud for Documents it knows.
//
// Routes (Local mode; worker/index.js): GET /api/sync  { configured, state, username, notices },
// POST /api/sync (sync now), POST /api/sync/notices/<id>/dismiss.

import { DurableObject } from "cloudflare:workers";
import { documentStore } from "./document-store.js";
import { cloudConfigured, cloudFetch } from "./cloud-link.js";

const EVERY = 5_000; // ms between syncs of the lists
const OPEN_WAIT = 10_000; // ms a tab waits for a shared Document to arrive
const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, "0")).join("");

export class AccountSync extends DurableObject {
	#sql = this.ctx.storage.sql;
	#running = null;

	constructor(ctx, env) {
		super(ctx, env);
		this.#sql.exec("CREATE TABLE IF NOT EXISTS docs (id TEXT PRIMARY KEY, seen INTEGER NOT NULL DEFAULT 0, shared INTEGER NOT NULL DEFAULT 0)");
		this.#sql.exec("CREATE TABLE IF NOT EXISTS notices (id INTEGER PRIMARY KEY AUTOINCREMENT, time TEXT NOT NULL, kind TEXT NOT NULL, original TEXT NOT NULL, name TEXT NOT NULL, copy TEXT, message TEXT NOT NULL)");
		this.#sql.exec("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)");
	}

	#get(key) {
		return this.#sql.exec("SELECT value FROM meta WHERE key = ?", key).toArray()[0]?.value ?? null;
	}
	#set(key, value) {
		this.#sql.exec("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", key, value);
	}
	#doc = (id) => this.env.DOCUMENT.get(this.env.DOCUMENT.idFromName(id));
	#row = (id) => this.#sql.exec("SELECT seen, shared FROM docs WHERE id = ?", id).toArray()[0] ?? null;
	#mark(id, seen, shared) {
		this.#sql.exec("INSERT INTO docs (id, seen, shared) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET seen = excluded.seen, shared = excluded.shared", id, seen, shared);
	}

	// Makes sure the sync loop is running.
	async start() {
		if (!cloudConfigured(this.env)) return;
		if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + 10);
	}

	async alarm() {
		await this.tick();
	}

	// One round of syncing; returns the status. Never throws: the cloud being unreachable is a state.
	tick() {
		if (!cloudConfigured(this.env)) return this.status();
		this.#running ??= this.#round().finally(() => (this.#running = null));
		return this.#running;
	}

	async #round() {
		try {
			await this.#sync();
		} catch {
			this.#set("state", "offline");
		}
		await this.ctx.storage.setAlarm(Date.now() + EVERY);
		return this.status();
	}

	status() {
		const configured = cloudConfigured(this.env);
		if (!configured) return { configured, state: "off", username: null, notices: [] };
		const notices = this.#sql.exec("SELECT id, time, kind, original, name, copy, message FROM notices ORDER BY id").toArray();
		return { configured, state: this.#get("state") ?? "starting", username: this.#get("username"), notices };
	}

	dismiss(id) {
		this.#sql.exec("DELETE FROM notices WHERE id = ?", id);
	}

	sharedList() {
		return JSON.parse(this.#get("shared") ?? "[]");
	}

	async #sync() {
		const me = await cloudFetch(this.env, "/api/account");
		if (me.status === 401) return this.#set("state", "key refused");
		if (!me.ok) throw new Error("cloud answered " + me.status);
		this.#set("username", (await me.json()).username ?? null);
		const [owned, shared] = await Promise.all(["/api/documents/details", "/api/documents/shared"].map(async (path) => {
			const response = await cloudFetch(this.env, path);
			if (!response.ok) throw new Error(path + " answered " + response.status);
			return response.json();
		}));
		this.#set("shared", JSON.stringify(shared));
		this.#set("state", "synced");

		const store = documentStore(this.env);
		const ownedIds = new Set(owned.map((entry) => entry.id));
		const sharedIds = new Set(shared.map((entry) => entry.id));

		for (const entry of owned) {
			await store.adopt(entry.id, entry.name);
			await store.rename(entry.id, entry.name);
			this.#mark(entry.id, 1, 0);
		}
		for (const { id } of await store.list()) {
			if (ownedIds.has(id)) continue;
			const row = this.#row(id);
			if (row?.shared) {
				if (sharedIds.has(id)) this.#mark(id, 1, 1);
				else if (row.seen) await this.#gone(id);
				else await this.#drop(id);
			} else if (row?.seen) {
				await this.#gone(id); // it was in the cloud, and is not now: deleted
			} else {
				// Made here, never seen in the cloud: register it under its id; its content follows by sync.
				const name = (await store.list()).find((entry) => entry.id === id)?.name ?? "Untitled";
				const made = await cloudFetch(this.env, "/api/documents", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, name }) });
				if (made.ok) this.#mark(id, 1, 0);
				else if (made.status !== 409) throw new Error("could not register a Document: " + made.status);
			}
		}
		for (const { id } of this.#sql.exec("SELECT id FROM docs").toArray()) {
			if (!(await store.owns(id))) this.#sql.exec("DELETE FROM docs WHERE id = ?", id);
		}
		for (const { id, shared: isShared } of this.#sql.exec("SELECT id, shared FROM docs WHERE seen = 1").toArray()) {
			if (isShared && !sharedIds.has(id)) continue;
			await this.#follow(id);
		}
	}

	#follow(id) {
		return this.#doc(id).fetch(`http://document/follow?document=${id}`, { method: "POST" }).catch(() => {});
	}

	// The cloud ended or refused a Document's sync: 404 / 4404 (gone) or 4403 (this Account lost edit).
	async refused(id, code) {
		if (!this.#row(id)?.seen) return; // not a Document the cloud has ever had: it simply is not registered yet
		if (code === 4403) await this.#rebuild(id);
		else await this.#gone(id);
		await this.ctx.storage.setAlarm(Date.now() + 100);
	}

	async #nameOf(id) {
		return (await documentStore(this.env).list()).find((entry) => entry.id === id)?.name ?? "Untitled";
	}

	// Saves the copy of `id` as a new Document of its own (to be registered in the cloud next round); returns the new id,
	// or null when the copy holds nothing the cloud has not seen.
	async #saveCopy(id, name) {
		const { unsynced } = await (await this.#doc(id).fetch(`http://document/unsynced?document=${id}`)).json();
		if (!unsynced) return null;
		const bytes = await (await this.#doc(id).fetch(`http://document/copy?document=${id}`)).arrayBuffer();
		const copy = newId();
		await this.#doc(copy).fetch(`http://document/adopt?document=${copy}`, { method: "POST", body: bytes });
		await documentStore(this.env).create(copy, "local", `${name} (offline copy)`);
		return copy;
	}

	#notice(kind, original, name, copy, message) {
		this.#sql.exec("INSERT INTO notices (time, kind, original, name, copy, message) VALUES (?, ?, ?, ?, ?, ?)", new Date().toISOString(), kind, original, name, copy, message);
	}

	// The Account lost edit: keep what was done here as a new Document, and make the original match the cloud again.
	async #rebuild(id) {
		const name = await this.#nameOf(id);
		const copy = await this.#saveCopy(id, name);
		await this.#doc(id).fetch(`http://document/reset?document=${id}`, { method: "POST" });
		await this.#follow(id);
		if (copy) this.#notice("lost-edit", id, name, copy, `You no longer have edit access to "${name}". Your offline changes were saved as a new Document, "${name} (offline copy)", and "${name}" now matches the cloud.`);
	}

	// The Document was deleted in the cloud (or access to it removed): drop the copy, keeping any changes the cloud never saw.
	async #gone(id) {
		const name = await this.#nameOf(id);
		const copy = await this.#saveCopy(id, name);
		await this.#drop(id);
		if (copy) this.#notice("deleted", id, name, copy, `"${name}" was deleted in the cloud, or your access to it was removed. Your changes here were saved as a new Document, "${name} (offline copy)".`);
	}

	async #drop(id) {
		await this.#doc(id).fetch(`http://document/purge?document=${id}`, { method: "POST" });
		await documentStore(this.env).remove(id);
		this.#sql.exec("DELETE FROM docs WHERE id = ?", id);
	}

	// A tab asks for Document `id` on this Local server. One shared with the Account and not yet here is fetched now, and the
	// tab waits for it. Returns whether the Document is (now) here.
	async open(id) {
		const store = documentStore(this.env);
		if (await store.owns(id)) return true;
		if (!cloudConfigured(this.env)) return false;
		let entry = this.sharedList().find((one) => one.id === id);
		if (!entry) {
			await this.tick();
			entry = this.sharedList().find((one) => one.id === id);
			if (await store.owns(id)) return true;
		}
		if (!entry) return false;
		await store.adopt(id, entry.name);
		this.#mark(id, 1, 1);
		await this.#follow(id);
		for (const end = Date.now() + OPEN_WAIT; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 100))) {
			if ((await this.#doc(id).fetch(`http://document/copy?document=${id}`)).ok) return true;
		}
		return false;
	}
}

// The /api/sync routes (Local mode); null for any other request.
export async function syncRoutes(request, env) {
	const { pathname } = new URL(request.url);
	if (pathname !== "/api/sync" && !pathname.startsWith("/api/sync/")) return null;
	const sync = syncOf(env);
	if (!sync) return Response.json({ configured: false, state: "off", username: null, notices: [] });
	if (pathname === "/api/sync" && request.method === "GET") return Response.json(await sync.status(), { headers: { "cache-control": "no-store" } });
	if (pathname === "/api/sync" && request.method === "POST") return Response.json(await sync.tick(), { headers: { "cache-control": "no-store" } });
	const dismiss = pathname.match(/^\/api\/sync\/notices\/(\d+)\/dismiss$/);
	if (dismiss && request.method === "POST") {
		await sync.dismiss(Number(dismiss[1]));
		return new Response(null, { status: 204 });
	}
	return new Response("not found", { status: 404 });
}

// The account sync's object, when this Worker is a Local server with a cloud to sync with; else null.
export const syncOf = (env) => (cloudConfigured(env) && env.SYNC ? env.SYNC.get(env.SYNC.idFromName("account")) : null);
