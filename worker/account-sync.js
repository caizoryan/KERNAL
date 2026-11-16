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
// After the Documents, the Library (ticket 20, library/library-sync.js): versions are collected both ways (the ones this
// Account made are uploaded, parents first; the cloud's it lacks are fetched), then each component's Draft is merged file by
// file against its files as of the last sync (kept here in `meta`, one row `library-base:<component>` each): a file changed
// on one side takes that side; changed on both, the cloud's text stays and the local text is saved beside it as
// `<name>.conflict-local-<when>.<ext>`, and a `conflict` notice says so. The cloud is written first, then this server, each
// conditional on the record being as it was read; a component whose writes did not both land keeps its old base and is
// merged again next round. One failing component never stops the rest or the Documents.
//
// And the previews (the PNG each Document shows on the Documents page), at most once a minute, and on a manual sync: for each
// Document both sides know, one missing on a side gets the other's, and when both have one the newer wins. A preview keeps the
// time it was made (R2 customMetadata, sent as x-preview-time) when copied. A view-only shared Document's preview is not pushed
// (the cloud answers 403, skipped); one failing preview never stops the others.
//
// A Document shared with the Account is synced only once opened here (open(), called when a tab asks for it), and dropped
// the same way when access is removed. Names come from the cloud for Documents it knows.
//
// Routes (Local mode; worker/index.js): GET /api/sync  { configured, state, username, notices },
// POST /api/sync (sync now), POST /api/sync/notices/<id>/dismiss.

import { DurableObject } from "cloudflare:workers";
import { documentStore } from "./document-store.js";
import { cloudConfigured, cloudFetch } from "./cloud-link.js";
import { libraryFor } from "./library-object.js";
import { versionStore } from "./component-versions.js";
import { fingerprint } from "../library/library.js";
import { previewTime } from "./documents-page.js";
import { mergeLibraries } from "../library/library-sync.js";

const EVERY = 5_000; // ms between syncs of the lists
const PREVIEWS_EVERY = 60_000; // ms between preview syncs (one R2 head per Document)
const OPEN_WAIT = 10_000; // ms a tab waits for a shared Document to arrive
const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, "0")).join("");

export class AccountSync extends DurableObject {
	#sql = this.ctx.storage.sql;
	#running = null;
	#previewsNow = false; // a manual sync was asked for: sync the previews this round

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
	tick(manual = false) {
		if (!cloudConfigured(this.env)) return this.status();
		if (manual) {
			if (this.#running) return this.#running.then(() => this.tick(true)); // a round under way may be past its previews
			this.#previewsNow = true;
		}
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

		try {
			await this.#syncPreviews(new Set([...ownedIds, ...sharedIds]));
		} catch {
			// previews are tried again next round
		}

		const username = this.#get("username");
		if (username && this.env.LIBRARY) {
			try {
				await this.#syncLibrary(username);
				this.#set("library-error", null);
			} catch (error) {
				this.#set("library-error", error.message); // the Documents are synced; the Library is tried again next round
			}
		}
	}

	// --- previews ---

	// Each Document both sides know: the newer preview wins; a missing one gets the other's.
	async #syncPreviews(known) {
		const now = Date.now();
		if (!this.#previewsNow && now - Number(this.#get("previews-synced") ?? 0) < PREVIEWS_EVERY) return;
		this.#previewsNow = false;
		const response = await cloudFetch(this.env, "/api/documents/previews");
		if (!response.ok) throw new Error("/api/documents/previews answered " + response.status);
		const cloud = await response.json();
		const store = documentStore(this.env);
		for (const { id } of await store.list()) {
			if (!known.has(id)) continue;
			try {
				const head = await this.env.PREVIEWS.head(id);
				const here = head ? previewTime(head) : null;
				const there = cloud[id] ?? null;
				if (there !== null && (here === null || there > here)) {
					const got = await cloudFetch(this.env, `/api/documents/${id}/preview`);
					if (!got.ok) continue;
					const time = Number(got.headers.get("x-preview-time")) || there;
					await this.env.PREVIEWS.put(id, await got.arrayBuffer(), { httpMetadata: { contentType: "image/png" }, customMetadata: { time: String(time) } });
				} else if (here !== null && (there === null || here > there)) {
					const object = await this.env.PREVIEWS.get(id);
					if (!object) continue;
					await cloudFetch(this.env, `/api/documents/${id}/preview`, { method: "POST", headers: { "x-preview-time": String(here) }, body: await object.arrayBuffer() }); // 403: view only, skipped
				}
			} catch {
				// this one is tried again next time; the rest go on
			}
		}
		this.#set("previews-synced", String(now));
	}

	// --- the Library ---

	#libraryBase() {
		const base = {};
		for (const { key, value } of this.#sql.exec("SELECT key, value FROM meta WHERE key LIKE 'library-base:%'").toArray()) base[key.slice("library-base:".length)] = JSON.parse(value);
		return base;
	}

	async #descends(store, id, ancestor) {
		for (let found = await store.version(id), steps = 0; found && steps < 100_000; found = found.parent ? await store.version(found.parent) : null, steps++) {
			if (found.id === ancestor) return true;
		}
		return false;
	}

	// Uploads version `id` and the ancestors of it the cloud lacks that this Account made (the cloud refuses anyone else's), oldest first.
	async #upload(store, username, id, known) {
		const chain = [];
		for (let at = id; at && !known.has(at); ) {
			const record = await store.version(at);
			if (!record || record.author !== username) break;
			chain.unshift(record);
			at = record.parent;
		}
		for (const record of chain) {
			const files = {};
			for (const path of Object.keys(record.files)) files[path] = await store.file(record.id, path);
			const response = await cloudFetch(this.env, "/api/library/versions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ record, files }) });
			if (!response.ok) throw new Error(`the cloud refused version ${record.id}: ${response.status}`);
			known.add(record.id);
		}
	}

	// Fetches version `id` and the ancestors of it this server lacks.
	async #fetch(store, id) {
		for (let at = id; at && !(await store.version(at)); ) {
			const response = await cloudFetch(this.env, `/api/library/versions/${at}`);
			if (!response.ok) throw new Error(`the cloud has no version ${at}: ${response.status}`);
			const { record, files } = await response.json();
			await store.importVersion(record, files);
			at = record.parent;
		}
	}

	async #syncLibrary(username) {
		const library = libraryFor(this.env, { id: "local", username });
		const store = versionStore(this.env);
		const exported = await library.drafts();
		// The Account's own components, and others' that were added from them (they have versions).
		const local = Object.fromEntries(Object.entries(exported).filter(([component, rec]) => component.startsWith(`${username}/`) || rec.versions.length > 0));
		const response = await cloudFetch(this.env, "/api/library/state");
		if (!response.ok) throw new Error(`/api/library/state answered ${response.status}`);
		const { components: cloud } = await response.json();

		// Versions go both ways first, so a record is never written before the versions it lists are there.
		const known = new Set(Object.values(cloud).flatMap((rec) => rec.versions));
		for (const rec of Object.values(local)) for (const id of rec.versions) await this.#upload(store, username, id, known).catch(() => {});
		for (const id of known) await this.#fetch(store, id).catch(() => {});

		const base = this.#libraryBase();
		const { merged, changed, base: next, conflicts } = await mergeLibraries({
			local,
			cloud,
			base,
			now: Date.now(),
			descends: (id, ancestor) => this.#descends(store, id, ancestor),
			timeOf: async (id) => (await store.version(id))?.time ?? 0,
		});

		// The cloud first, then here; each only if the record is still as it was read.
		const write = async (components, put, current) => {
			if (components.length === 0) return new Set();
			const set = {};
			const expect = {};
			for (const component of components) {
				set[component] = merged[component] ?? null;
				expect[component] = await fingerprint(current[component] ?? null);
			}
			return new Set((await put(set, expect)).applied);
		};
		const onCloud = await write(changed.cloud, async (set, expect) => {
			const posted = await cloudFetch(this.env, "/api/library/state", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ set, expect }) });
			if (!posted.ok) throw new Error(`the cloud refused the Library: ${posted.status}`);
			return posted.json();
		}, cloud);
		const onLocal = await write(changed.local.filter((component) => !changed.cloud.includes(component) || onCloud.has(component)), (set, expect) => library.putDrafts(set, expect), exported);

		// A component is settled when everything it needed was written; only then does its base move on.
		const settled = (component) => (!changed.cloud.includes(component) || onCloud.has(component)) && (!changed.local.includes(component) || onLocal.has(component));
		for (const component of new Set([...Object.keys(next), ...Object.keys(base)])) {
			if (!settled(component)) continue;
			if (component in next) this.#set(`library-base:${component}`, JSON.stringify(next[component]));
			else this.#sql.exec("DELETE FROM meta WHERE key = ?", `library-base:${component}`);
		}
		for (const { component, path, copy } of conflicts) {
			if (!settled(component)) continue;
			this.#notice("conflict", component, `${component}/${path}`, `${component}/${copy}`, `"${component}/${path}" was changed here and in the cloud while they were apart. The cloud's text was kept, and yours was saved beside it as "${component}/${copy}". Compare the two, then remove the one you do not want.`);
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
	if (pathname === "/api/sync" && request.method === "POST") return Response.json(await sync.tick(true), { headers: { "cache-control": "no-store" } });
	const dismiss = pathname.match(/^\/api\/sync\/notices\/(\d+)\/dismiss$/);
	if (dismiss && request.method === "POST") {
		await sync.dismiss(Number(dismiss[1]));
		return new Response(null, { status: 204 });
	}
	return new Response("not found", { status: 404 });
}

// The account sync's object, when this Worker is a Local server with a cloud to sync with; else null.
export const syncOf = (env) => (cloudConfigured(env) && env.SYNC ? env.SYNC.get(env.SYNC.idFromName("account")) : null);
