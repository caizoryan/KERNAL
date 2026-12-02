// The Local server syncs your Account (ADR 0022, ADR 0026). One Durable Object per Local server (Local mode with
// CLOUD_URL and CLOUD_KEY, worker/cloud-link.js) that runs a round:
//
//   - every 60 s while idle, every 10 s for a minute after the Worker was last used (a page, a tab, an agent), 3 s after a
//     Document changed here while its link was down, and at once on a manual sync (POST /api/sync); after a failed round
//     (cloud unreachable, 429, 5xx, a refused key) it backs off 60 s doubling to 5 min;
//   - asks the cloud, with the API key, which Documents the Account owns (/api/documents/details) and which are shared
//     with it (/api/documents/shared), and makes each owned one known here by its id and name;
//   - syncs a Document only when it needs it, once (POST /sync-once on its object: connect, exchange, close; a Document open
//     in a tab here keeps its own live link instead, worker/document-object.js). It needs it when its cloud `updated` is not
//     what was recorded at its last sync (`docs.synced`), when it was never synced, when it holds changes the cloud has not
//     seen (`docs.dirty`, set when its object says `changed`, and checked for every Document every 5 minutes), and on a manual
//     sync. A Document that needs nothing is not touched, so the cloud's copy of it stays asleep;
//   - registers a Document made here (offline) in the cloud under its own id (POST /api/documents { id, name }), after which
//     it syncs like the rest;
//   - after a deploy changed the cloud's Core (and on the first round), asks every Document to upload the Core versions it
//     holds that the cloud lacks (ADR 0036), so a Document made here loads in the cloud though nobody edits it here again;
//   - drops a copy the cloud no longer lists (deleted, or access removed) and one whose sync answers 404 / closes 4404 (found by
//     the one-shot sync, or by the live link of a Document that is open);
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
// And the previews (the PNG each Document shows on the Documents page), only on a manual sync, after a Document was synced
// (its preview may have changed), or every 10 minutes: for each
// Document both sides know, one missing on a side gets the other's, and when both have one the newer wins. A preview keeps the
// time it was made (R2 customMetadata, sent as x-preview-time) when copied. A view-only shared Document's preview is not pushed
// (the cloud answers 403, skipped); one failing preview never stops the others.
//
// A Document shared with the Account is synced only once opened here (open(), called when a tab asks for it), and dropped
// the same way when access is removed. Names come from the cloud for Documents it knows. The Library is synced every round
// when idle, and at most every 30 s while active.
//
// Routes (Local mode; worker/index.js): GET /api/sync  { configured, state, username, notices },
// POST /api/sync (sync now), POST /api/sync/notices/<id>/dismiss.

import { DurableObject } from "cloudflare:workers";
import { documentStore } from "./document-store.js";
import { cloudConfigured, cloudFetch } from "./cloud-link.js";
import { libraryFor } from "./library-object.js";
import { versionStore } from "./component-versions.js";
import { fingerprint } from "../library/library.js";
import { newId, previewTime } from "./documents-page.js";
import { mergeLibraries } from "../library/library-sync.js";
import { reconcile } from "../core/radial-arrangement.js";

const EVERY_IDLE = 60_000; // ms between rounds while nobody is using this Local server
const EVERY_ACTIVE = 10_000; // ms between rounds for ACTIVE_FOR after the Worker was last used
const ACTIVE_FOR = 60_000;
const AFTER_EDIT = 3_000; // ms until the round after a Document changed here with no link up
const BACKOFF_MAX = 300_000; // ms: rounds after a failure wait EVERY_IDLE, doubling up to this
const SWEEP_EVERY = 300_000; // ms between asking every Document whether it holds changes the cloud has not seen
const PREVIEWS_EVERY = 600_000; // ms between preview syncs when nothing else suggests one (one R2 head per Document in the cloud)
const LIBRARY_ACTIVE_GAP = 30_000;
const ONCE_BATCH = 4; // Documents synced at the same time

export class AccountSync extends DurableObject {
	#sql = this.ctx.storage.sql;
	#running = null;
	#manual = false; // a manual sync was asked for: do everything this round
	#fails = 0; // rounds that failed in a row
	#activeAt = 0; // the Worker was last used
	#lastEnd = 0; // when the last round ended

	constructor(ctx, env) {
		super(ctx, env);
		this.#sql.exec("CREATE TABLE IF NOT EXISTS docs (id TEXT PRIMARY KEY, seen INTEGER NOT NULL DEFAULT 0, shared INTEGER NOT NULL DEFAULT 0)");
		for (const column of ["synced TEXT", "dirty INTEGER NOT NULL DEFAULT 0"]) {
			try {
				this.#sql.exec(`ALTER TABLE docs ADD COLUMN ${column}`);
			} catch {
				// already there
			}
		}
		this.#sql.exec("CREATE TABLE IF NOT EXISTS notices (id INTEGER PRIMARY KEY AUTOINCREMENT, time TEXT NOT NULL, kind TEXT NOT NULL, original TEXT NOT NULL, name TEXT NOT NULL, copy TEXT, message TEXT NOT NULL)");
		this.#sql.exec("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)");
	}

	#get(key) {
		return this.#sql.exec("SELECT value FROM meta WHERE key = ?", key).toArray()[0]?.value ?? null;
	}
	#set(key, value) {
		this.#sql.exec("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", key, value);
	}
	// The Radial menu arrangement's local copy: { arrangement|null, updated } or null (worker/radial-menu.js).
	radialMenu() {
		return JSON.parse(this.#get("radial-menu") ?? "null");
	}
	setRadialMenu(record) {
		this.#set("radial-menu", JSON.stringify(record));
	}
	#doc = (id) => this.env.DOCUMENT.get(this.env.DOCUMENT.idFromName(id));
	#row = (id) => this.#sql.exec("SELECT seen, shared FROM docs WHERE id = ?", id).toArray()[0] ?? null;
	#mark(id, seen, shared) {
		this.#sql.exec("INSERT INTO docs (id, seen, shared) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET seen = excluded.seen, shared = excluded.shared", id, seen, shared);
	}

	// The Worker was used: the loop is running, and rounds come every EVERY_ACTIVE for a while.
	async start() {
		if (!cloudConfigured(this.env)) return;
		this.#activeAt = Date.now();
		await this.#pull(this.#fails ? Date.now() + this.#delay() : Math.max(Date.now() + 10, this.#lastEnd + EVERY_ACTIVE));
	}

	// The next round no later than `at`.
	async #pull(at) {
		const alarm = await this.ctx.storage.getAlarm();
		if (alarm === null || alarm > at) await this.ctx.storage.setAlarm(at);
	}

	#delay() {
		if (this.#fails) return Math.min(BACKOFF_MAX, EVERY_IDLE * 2 ** (this.#fails - 1));
		return Date.now() - this.#activeAt < ACTIVE_FOR ? EVERY_ACTIVE : EVERY_IDLE;
	}

	// A Document's object says it holds changes the cloud has not seen and has no link up to carry them: sync it soon.
	async changed(id) {
		this.#sql.exec("INSERT INTO docs (id, dirty) VALUES (?, 1) ON CONFLICT(id) DO UPDATE SET dirty = 1", id);
		if (cloudConfigured(this.env) && !this.#fails) await this.#pull(Date.now() + AFTER_EDIT);
	}

	async alarm() {
		await this.tick();
	}

	// One round of syncing; returns the status. Never throws: the cloud being unreachable is a state.
	tick(manual = false) {
		if (!cloudConfigured(this.env)) return this.status();
		if (manual) {
			if (this.#running) return this.#running.then(() => this.tick(true)); // a round under way may be past its Documents
			this.#manual = true;
			this.#fails = 0;
		}
		this.#running ??= this.#round().finally(() => (this.#running = null));
		return this.#running;
	}

	async #round() {
		try {
			if (await this.#sync()) this.#fails = 0;
			else this.#fails++;
		} catch {
			this.#set("state", "offline");
			this.#fails++;
		}
		this.#manual = false;
		this.#lastEnd = Date.now();
		await this.ctx.storage.setAlarm(Date.now() + this.#delay());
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

	// One round; false when the cloud refused the key (a failure for the backoff), an error thrown when it could not be reached.
	async #sync() {
		const manual = this.#manual;
		const active = Date.now() - this.#activeAt < ACTIVE_FOR;
		if (manual || !this.#get("username")) {
			const me = await cloudFetch(this.env, "/api/account");
			if (me.status === 401) return void this.#set("state", "key refused");
			if (!me.ok) throw new Error("cloud answered " + me.status);
			this.#set("username", (await me.json()).username ?? null);
		}
		const [owned, shared] = await Promise.all(["/api/documents/details", "/api/documents/shared"].map(async (path) => {
			const response = await cloudFetch(this.env, path);
			if (response.status === 401) return null;
			if (!response.ok) throw new Error(path + " answered " + response.status);
			return response.json();
		}));
		if (!owned || !shared) return void this.#set("state", "key refused");
		this.#set("shared", JSON.stringify(shared));
		this.#set("state", "synced");
		await this.#syncRadialMenu().catch(() => {}); // tried again next round; the Documents below do not wait on it

		const store = documentStore(this.env);
		const ownedIds = new Set(owned.map((entry) => entry.id));
		const sharedById = new Map(shared.map((entry) => [entry.id, entry]));
		const sharedIds = new Set(sharedById.keys());

		for (const entry of owned) {
			await store.adopt(entry.id, entry.name, entry);
			await store.rename(entry.id, entry.name);
			this.#mark(entry.id, 1, 0);
		}
		for (const { id, name, branchedFrom } of await store.list()) {
			if (ownedIds.has(id)) continue;
			const row = this.#row(id);
			if (row?.shared) {
				const entry = sharedById.get(id);
				if (entry) {
					await store.adopt(id, entry.name, entry);
					await store.rename(id, entry.name);
					this.#mark(id, 1, 1);
				} else if (row.seen) await this.#gone(id);
				else await this.#drop(id);
			} else if (row?.seen) {
				await this.#gone(id); // it was in the cloud, and is not now: deleted
			} else {
				// Made here, never seen in the cloud: register it under its id; its content follows by sync.
				const made = await cloudFetch(this.env, "/api/documents", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, name, branchedFrom }) });
				if (made.ok) this.#mark(id, 1, 0);
				else if (made.status !== 409) throw new Error("could not register a Document: " + made.status);
			}
		}
		for (const { id } of this.#sql.exec("SELECT id FROM docs").toArray()) {
			if (!(await store.owns(id))) this.#sql.exec("DELETE FROM docs WHERE id = ?", id);
		}
		const synced = await this.#syncDocuments(new Map([...owned, ...shared].map((entry) => [entry.id, entry.updated ?? ""])), sharedIds, manual);
		await this.#sweepCore().catch(() => {}); // tried again next round

		try {
			await this.#syncPreviews(new Set([...ownedIds, ...sharedIds]), manual || synced > 0);
		} catch {
			// previews are tried again next round
		}

		const username = this.#get("username");
		if (username && this.env.LIBRARY && (manual || !active || Date.now() - Number(this.#get("library-synced") ?? 0) >= LIBRARY_ACTIVE_GAP)) {
			try {
				await this.#syncLibrary(username);
				this.#set("library-error", null);
			} catch (error) {
				this.#set("library-error", error.message); // the Documents are synced; the Library is tried again next round
			}
			this.#set("library-synced", String(Date.now()));
		}
		return true;
	}

	// The Radial menu arrangement: one GET; the later `updated` wins and is written to the other side. A reset is a record
	// (arrangement null) like any edit. A local write goes to the cloud, which stamps its own time; that answer is kept
	// here so the two sides then agree.
	async #syncRadialMenu() {
		const response = await cloudFetch(this.env, "/api/radial-menu");
		if (!response.ok) throw new Error("radial-menu answered " + response.status);
		const there = await response.json();
		const cloud = { arrangement: there.isDefault ? null : there.arrangement, updated: there.updated };
		const here = this.radialMenu();
		const action = reconcile(here, cloud);
		if (action === "pull") this.setRadialMenu(cloud);
		else if (action === "push") {
			const sent = here.arrangement
				? await cloudFetch(this.env, "/api/radial-menu", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ arrangement: here.arrangement }) })
				: await cloudFetch(this.env, "/api/radial-menu", { method: "DELETE" });
			if (!sent.ok) throw new Error("radial-menu answered " + sent.status); // e.g. 400: kept here, retried
			const stored = await sent.json();
			this.setRadialMenu({ arrangement: stored.isDefault ? null : stored.arrangement, updated: stored.updated });
		}
	}

	// --- Documents, on demand ---

	// Syncs each Document that needs it, once (see the header); returns how many were synced.
	async #syncDocuments(updated, sharedIds, manual) {
		const sweep = manual || Date.now() - Number(this.#get("swept") ?? 0) >= SWEEP_EVERY;
		const needing = [];
		for (const { id, shared, synced, dirty } of this.#sql.exec("SELECT id, shared, synced, dirty FROM docs WHERE seen = 1").toArray()) {
			if (shared && !sharedIds.has(id)) continue;
			const now = updated.get(id) ?? "";
			if (manual || synced === null || synced !== now) needing.push({ id, now, check: false });
			else if (dirty || sweep) needing.push({ id, now, check: true });
		}
		if (sweep) this.#set("swept", String(Date.now()));
		let count = 0;
		for (let at = 0; at < needing.length; at += ONCE_BATCH) {
			await Promise.all(
				needing.slice(at, at + ONCE_BATCH).map(async ({ id, now, check }) => {
					if (check) {
						// Nothing new in the cloud: only a copy that holds changes of its own is synced.
						const asked = await this.#doc(id).fetch(`http://document/unsynced?document=${id}`).then((response) => response.json(), () => null);
						if (!asked) return;
						if (!asked.unsynced) return void this.#sql.exec("UPDATE docs SET dirty = 0 WHERE id = ?", id);
					}
					const result = await this.#once(id);
					if (result.state === "synced") this.#sql.exec("UPDATE docs SET synced = ?, dirty = 0 WHERE id = ?", now, id), count++;
					else if (result.state === "live") this.#sql.exec("UPDATE docs SET synced = ?, dirty = ? WHERE id = ?", now, result.unsynced ? 1 : 0, id);
					else if (result.state === "refused") {
						if (this.#row(id)?.seen) await (result.code === 4403 ? this.#rebuild(id) : this.#gone(id));
					}
				}),
			);
		}
		return count;
	}

	// --- Core versions (ADR 0036) ---

	// When the cloud's Core is not what it was at the last sweep (a deploy; the first round with this code), every Document
	// here is asked to make the Core versions it holds known to the cloud. A Document does that by itself when it changes or
	// syncs, but one only looked at in the cloud does neither, and a version the cloud refused before may be deployed now.
	async #sweepCore() {
		const response = await cloudFetch(this.env, "/api/component-versions");
		if (!response.ok) throw new Error("/api/component-versions answered " + response.status);
		const offered = await response.json();
		const seen = JSON.stringify(Object.keys(offered).sort().map((component) => [component, offered[component].id]));
		if (this.#get("core-swept") === seen) return;
		const ids = this.#sql.exec("SELECT id FROM docs WHERE seen = 1").toArray().map((row) => row.id);
		for (let at = 0; at < ids.length; at += ONCE_BATCH) {
			await Promise.all(ids.slice(at, at + ONCE_BATCH).map((id) => this.#doc(id).fetch(`http://document/share-core?document=${id}`, { method: "POST" })));
		}
		this.#set("core-swept", seen);
	}

	// --- previews ---

	// Each Document both sides know: the newer preview wins; a missing one gets the other's.
	async #syncPreviews(known, wanted) {
		const now = Date.now();
		if (!wanted && now - Number(this.#get("previews-synced") ?? 0) < PREVIEWS_EVERY) return;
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

	// Syncs Document `id` once with the cloud (see document-object.js: /sync-once); { state, code? }.
	async #once(id) {
		try {
			return await (await this.#doc(id).fetch(`http://document/sync-once?document=${id}`, { method: "POST" })).json();
		} catch {
			return { state: "offline" };
		}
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
		this.#sql.exec("UPDATE docs SET synced = NULL WHERE id = ?", id); // pulled again on the next round
		await this.#once(id);
		if (copy) this.#notice("lost-edit", id, name, copy, `You no longer have edit access to "${name}". Your offline changes were saved as a new Document, "${name} (offline copy)", and "${name}" now matches the cloud.`);
	}

	// The Document was deleted in the cloud (or access to it removed): drop the copy, keeping any changes the cloud never saw.
	async #gone(id) {
		if (!(await documentStore(this.env).owns(id))) return; // already dropped (the live link and the round can both find it gone)
		const name = await this.#nameOf(id);
		const copy = await this.#saveCopy(id, name);
		await this.#drop(id);
		if (copy) this.#notice("deleted", id, name, copy, `"${name}" was deleted in the cloud, or your access to it was removed. Your changes here were saved as a new Document, "${name} (offline copy)".`);
	}

	async #drop(id) {
		if (!(await documentStore(this.env).owns(id))) return;
		await this.#doc(id).fetch(`http://document/purge?document=${id}`, { method: "POST" });
		await documentStore(this.env).remove(id);
		this.#sql.exec("DELETE FROM docs WHERE id = ?", id);
		this.#set("shared", JSON.stringify(this.sharedList().filter((entry) => entry.id !== id)));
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
		await store.adopt(id, entry.name, entry);
		this.#mark(id, 1, 1);
		const result = await this.#once(id); // fetched now; the tab's own connection then keeps it live
		if (result.state === "refused") {
			await this.#gone(id); // the list was out of date: the cloud no longer has it for this Account
			return false;
		}
		return (await this.#doc(id).fetch(`http://document/copy?document=${id}`)).ok;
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
