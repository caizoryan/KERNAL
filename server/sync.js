// Manual Diff-and-Sync All. Opening a Document uses the same policy in sync-documents.js.
import { cloudJson, configured } from "./cloud.js";
import { HttpError } from "./http.js";
import { syncLibrary } from "./library-sync.js";
import { rememberAccount, syncDocuments } from "./sync-documents.js";

const pending = new WeakMap();

async function syncAll(env) {
	const index = await cloudJson(env, "/api/sync/metadata");
	await rememberAccount(env, index.account);
	const totals = await syncDocuments(env, index.documents);
	const changes = [env.DB.prepare("delete from trust where account = 'local'")];
	for (const { trusted, created } of index.trust) changes.push(env.DB.prepare("insert into trust values ('local', ?, ?)").bind(trusted, created));
	await env.DB.batch(changes);
	let conflicts = 0;
	try {
		const library = await syncLibrary(env, index.account);
		conflicts = library.conflicts;
		for (const error of library.errors ?? []) totals.errors.push(error);
	} catch (error) {
		totals.errors.push({ message: error.message });
	}
	return { ...totals, conflicts };
}

export const syncRoutes = [
	{ method: "GET", path: "/api/sync", policy: "account", handler({ env }) {
		return Response.json({ configured: configured(env) });
	} },
	{ method: "POST", path: "/api/sync", policy: "session", async handler({ env }) {
		if (!configured(env)) throw new HttpError(503, "no cloud Account is configured");
		if (!pending.has(env.DB)) pending.set(env.DB, syncAll(env).finally(() => pending.delete(env.DB)));
		return Response.json(await pending.get(env.DB));
	} },
];
