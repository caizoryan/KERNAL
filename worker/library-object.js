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

const COMMANDS = ["ls", "find", "read", "write", "mkdir", "cp", "mv", "rm", "take", "versions", "reload", "download", "add", "duplicate", "relatives", "descendants", "siblings", "offers", "notNow", "update", "swap"];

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
export async function handleLibraryRoute(request, env, account) {
	const match = new URL(request.url).pathname.match(/^\/api\/library\/([^/]+)\/([^/]+)\/download$/);
	if (!match || request.method !== "GET") return null;
	try {
		const { name, files } = await libraryFor(env, account).download(`${match[1]}/${match[2]}`);
		return new Response(zip(files), { headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="${name}.zip"`, "cache-control": "no-store" } });
	} catch (error) {
		return new Response(error.message, { status: /no such|bad path/.test(error.message) ? 404 : 500 });
	}
}
