// The Library Durable Object: one per Account, a thin adapter over the platform-free Library
// (library/library.js) with the object's storage and the shared version store (R2) and Core.
//
// The Worker reaches it through `libraryFor(env, account)`, which gives the Library's commands as
// functions (ls, find, read, write, mkdir, cp, mv, rm, take, versions, reload, download) for the
// caller's Account; the object is named by the Account's id, and its owner name is the username.

import { DurableObject } from "cloudflare:workers";
import { createLibrary } from "../library/library.js";
import { zip } from "../library/zip.js";
import { coreVersions, versionStore } from "./component-versions.js";

const COMMANDS = ["ls", "find", "read", "write", "mkdir", "cp", "mv", "rm", "take", "versions", "reload", "download", "add", "duplicate", "relatives", "descendants", "siblings", "offers", "notNow", "update", "swap", "drafts", "putDrafts"];

export class LibraryObject extends DurableObject {
	#libraries = new Map();

	// `account` is the username that owns what the Library makes. Only the Worker calls this, on the
	// object named by the caller's Account id, so it is not checked again here (the username of the
	// local Account may be reconfigured; its Library stays).
	async run(account, command, args) {
		if (!COMMANDS.includes(command)) throw new Error(`unknown Library command "${command}"`);
		const kv = this.ctx.storage.kv;
		if (!this.#libraries.has(account)) {
			this.#libraries.set(
				account,
				createLibrary({
					account,
					storage: {
						get: async (key) => kv.get(`lib:${key}`) ?? null,
						put: async (key, text) => kv.put(`lib:${key}`, text),
					},
					versions: versionStore(this.env),
					core: async () => (await coreVersions(this.env)).latest,
				})
			);
		}
		return this.#libraries.get(account)[command](...args);
	}
}

// The Library of `account` ({ id, username }, as worker/identity.js gives it), as the functions the agent tools take.
export function libraryFor(env, account) {
	const stub = env.LIBRARY.get(env.LIBRARY.idFromName(account.id));
	return Object.fromEntries(COMMANDS.map((command) => [command, (...args) => stub.run(account.username, command, args)]));
}

// GET /api/library/<owner>/<name>/download: a component folder, as a zip of its Draft's files
// (Core's newest version for `core/…`), from the caller's Library.
//
// And what a Local server syncs its Library with (ticket 20, library/library-sync.js), for any signed-in caller or API key:
//   GET  /api/library/state                { components: { "owner/name": record } }  the caller's Library, Core aside
//   POST /api/library/state                { set, expect } → { applied, stale, rejected }: putDrafts (a record is replaced
//                                          only if it still fingerprints as `expect`, so a sync that raced another loses safely)
//   GET  /api/library/versions/<id>        { record, files: { path: text } }  one version, to bring it over
//   POST /api/library/versions             { record, files }  stores a version made elsewhere; refused (403) unless the caller
//                                          is its author: an API key could otherwise pass off code as another Account's
//                                          and get around Trust (ADR 0023). A Core version is taken from anyone, when its files
//                                          are a Core version this server published (ADR 0036)
export async function handleLibraryRoute(request, env, account) {
	const { pathname } = new URL(request.url);
	const sync = pathname.match(/^\/api\/library\/(state|versions)(?:\/([0-9a-f]{64}))?$/);
	if (sync) return syncRoute(request, env, account, sync[1], sync[2]);
	const match = pathname.match(/^\/api\/library\/([^/]+)\/([^/]+)\/download$/);
	if (!match || request.method !== "GET") return null;
	try {
		const { name, files } = await libraryFor(env, account).download(`${match[1]}/${match[2]}`);
		return new Response(zip(files), { headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="${name}.zip"`, "cache-control": "no-store" } });
	} catch (error) {
		return new Response(error.message, { status: /no such|bad path/.test(error.message) ? 404 : 500 });
	}
}

async function syncRoute(request, env, account, what, id) {
	const text = (message, status) => new Response(message, { status, headers: { "content-type": "text/plain" } });
	const json = (value) => Response.json(value, { headers: { "cache-control": "no-store" } });
	const { method } = request;
	if (what === "state" && !id) {
		if (method === "GET") return json({ components: await libraryFor(env, account).drafts() });
		if (method !== "POST") return text("method not allowed", 405);
		const { set, expect } = await request.json().catch(() => ({}));
		if (!set || typeof set !== "object" || !expect || typeof expect !== "object") return text("expected { set, expect }", 400);
		return json(await libraryFor(env, account).putDrafts(set, expect));
	}
	if (what === "versions" && id && method === "GET") {
		const store = versionStore(env);
		const record = await store.version(id);
		if (!record) return text("no such version", 404);
		const files = {};
		for (const path of Object.keys(record.files)) files[path] = await store.file(id, path);
		return json({ record, files });
	}
	if (what === "versions" && !id && method === "POST") {
		const { record, files } = await request.json().catch(() => ({}));
		if (record?.author === "core" && typeof record.component === "string") {
			// A Core version another server published (ADR 0036): taken only when its files are a Core version published here,
			// so what it holds is this deploy's own code under another id.
			await coreVersions(env);
			if (!(await versionStore(env).coreVersionWith(record.component, record.files))) return text("no Core version here has these files", 403);
		} else if (record?.author !== account.username) return text("a version can only be uploaded by its author", 403);
		try {
			return json(await versionStore(env).importVersion(record, files));
		} catch (error) {
			return text(error.message, 400);
		}
	}
	return text("not found", 404);
}
