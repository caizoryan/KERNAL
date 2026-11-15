// The Library Durable Object: one per Account, a thin adapter over the platform-free Library
// (library/library.js) with the object's storage and the shared version store (R2) and Core.
//
// The Worker reaches it through `libraryFor(env, account)`, which gives the Library's commands as
// functions (ls, find, read, write, mkdir, cp, mv, rm, take, versions, reload, download). Until
// accounts land (ticket 07) the Account is the one local Account below; callers pass the Account in,
// so that ticket replaces LOCAL_ACCOUNT with the signed-in one and nothing here changes.

import { DurableObject } from "cloudflare:workers";
import { createLibrary } from "../library/library.js";
import { zip } from "../library/zip.js";
import { coreVersions, versionStore } from "./component-versions.js";

// The username that owns the Library while there are no accounts (ticket 07).
export const LOCAL_ACCOUNT = "aaryan";

const COMMANDS = ["ls", "find", "read", "write", "mkdir", "cp", "mv", "rm", "take", "versions", "reload", "download"];

export class LibraryObject extends DurableObject {
	#libraries = new Map();

	// `account` names the Account this object is for; an object answers for one only.
	async run(account, command, args) {
		if (!COMMANDS.includes(command)) throw new Error(`unknown Library command "${command}"`);
		const kv = this.ctx.storage.kv;
		const owner = kv.get("account");
		if (owner === undefined) kv.put("account", account);
		else if (owner !== account) throw new Error("this Library belongs to another Account");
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

// The Library of `account`, as the functions the agent tools take.
export function libraryFor(env, account = LOCAL_ACCOUNT) {
	const stub = env.LIBRARY.get(env.LIBRARY.idFromName(account));
	return Object.fromEntries(COMMANDS.map((command) => [command, (...args) => stub.run(account, command, args)]));
}

// GET /api/library/<owner>/<name>/download: a component folder, as a zip of its Draft's files
// (Core's newest version for `core/…`). Local mode has no sign-in, so it is the local Account's Library.
export async function handleLibraryRoute(request, env) {
	const match = new URL(request.url).pathname.match(/^\/api\/library\/([^/]+)\/([^/]+)\/download$/);
	if (!match || request.method !== "GET") return null;
	try {
		const { name, files } = await libraryFor(env).download(`${match[1]}/${match[2]}`);
		return new Response(zip(files), { headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="${name}.zip"`, "cache-control": "no-store" } });
	} catch (error) {
		return new Response(error.message, { status: /no such|bad path/.test(error.message) ? 404 : 500 });
	}
}
