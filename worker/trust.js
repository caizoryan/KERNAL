// Trust in the Worker (ADR 0023): the Accounts whose component versions a person has agreed to run.
//
//   GET    /api/trust            { trusted: [username], canChange }
//   PUT    /api/trust/<account>  agree to run that Account's code (204; 404 no such Account)
//   DELETE /api/trust/<account>  stop trusting them (204)
//
// Trust can only be changed in the cloud, by the person signed in (a session): never on the Local
// server's Worker, and never through an API key (identify marks a key's Account `apiKey: true`,
// worker/identity.js; a key may read Trust but every change is refused). In the cloud, Trust is read from D1. The Local server's Worker
// has no Trust of its own to change: it answers from a copy (`localCopy`, empty until ticket 14 makes
// the Local server fill it from the cloud through its API key and keep it for offline use).
// Called from worker/index.js for a caller who has an Account.

import { isCloud } from "./identity.js";
import { checkUsername } from "./accounts.js";

const text = (message, status) => new Response(message, { status, headers: { "content-type": "text/plain" } });

// The Trust seam: list(account) -> usernames, add, remove. D1 in the cloud.
export function trustStore(env) {
	if (!isCloud(env)) return { list: async () => [], add: async () => {}, remove: async () => {} };
	const db = env.DB;
	return {
		async list(accountId) {
			return (await db.prepare("SELECT trusted FROM trust WHERE account = ? ORDER BY trusted").bind(accountId).all()).results.map((row) => row.trusted);
		},
		async add(accountId, trusted) {
			await db.prepare("INSERT OR IGNORE INTO trust (account, trusted, created) VALUES (?, ?, ?)").bind(accountId, trusted, new Date().toISOString()).run();
		},
		async remove(accountId, trusted) {
			await db.prepare("DELETE FROM trust WHERE account = ? AND trusted = ?").bind(accountId, trusted).run();
		},
	};
}

// Answers a /api/trust request, or null when the path is not one.
export async function handleTrust(request, env, account) {
	const { pathname } = new URL(request.url);
	const one = pathname.match(/^\/api\/trust\/([^/]+)$/);
	if (pathname !== "/api/trust" && !one) return null;
	const store = trustStore(env);
	const canChange = isCloud(env) && account.apiKey !== true;

	if (pathname === "/api/trust") {
		if (request.method !== "GET") return text("method not allowed", 405);
		return Response.json({ trusted: await store.list(account.id), canChange }, { headers: { "cache-control": "no-store" } });
	}
	if (request.method !== "PUT" && request.method !== "DELETE") return text("method not allowed", 405);
	if (!canChange) return text("Trust can only be changed in the cloud, signed in", 403);
	const checked = checkUsername(decodeURIComponent(one[1]));
	if (!checked.ok) return text(checked.message, 400);
	if (request.method === "DELETE") {
		await store.remove(account.id, checked.username);
		return new Response(null, { status: 204 });
	}
	if (!(await env.DB.prepare("SELECT 1 FROM user WHERE username = ?").bind(checked.username).first())) return text(`no Account named ${checked.username}`, 404);
	await store.add(account.id, checked.username);
	return new Response(null, { status: 204 });
}
