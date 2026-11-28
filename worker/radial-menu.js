// The Radial menu arrangement in the Worker, one per Account (spec: .scratch/radial-menu/spec.md).
//
//   GET    /api/radial-menu   { arrangement, updated, isDefault }  the default when nothing is stored (updated null)
//   PUT    /api/radial-menu   { arrangement } stores it (400 when invalid); answers as GET
//   DELETE /api/radial-menu   back to the default; answers as GET (`updated` is when it was reset)
//
// Unlike Trust, a signed-in session and an API key may both change it, in either mode. The cloud keeps it in D1. A Local
// server keeps its copy in its AccountSync object (worker/account-sync.js), which reconciles it with the cloud each round:
// the later `updated` wins. Called from worker/index.js for a caller who has an Account.

import { isCloud } from "./identity.js";
import { DEFAULT_ARRANGEMENT } from "../core/radial-menu.js";
import { validateArrangement, MAX_BYTES } from "../core/radial-arrangement.js";

const text = (message, status) => new Response(message, { status, headers: { "content-type": "text/plain" } });

// The seam: get(account) -> { arrangement|null, updated } or null; put(account, record). D1 in the cloud; the Local
// server's AccountSync object otherwise (env.SYNC is bound in Local mode whether or not a cloud is configured).
export function radialMenuStore(env) {
	if (!isCloud(env)) {
		const object = () => env.SYNC.get(env.SYNC.idFromName("account"));
		return { get: () => object().radialMenu(), put: (_account, record) => object().setRadialMenu(record) };
	}
	return {
		async get(accountId) {
			const row = await env.DB.prepare("SELECT arrangement, updated FROM radial_menu WHERE account = ?").bind(accountId).first();
			return row ? { arrangement: row.arrangement === null ? null : JSON.parse(row.arrangement), updated: row.updated } : null;
		},
		async put(accountId, record) {
			await env.DB.prepare("INSERT INTO radial_menu (account, arrangement, updated) VALUES (?, ?, ?) ON CONFLICT(account) DO UPDATE SET arrangement = excluded.arrangement, updated = excluded.updated")
				.bind(accountId, record.arrangement === null ? null : JSON.stringify(record.arrangement), record.updated)
				.run();
		},
	};
}

// What the API answers for a stored record (or none).
export const shown = (record) => ({ arrangement: record?.arrangement ?? DEFAULT_ARRANGEMENT, updated: record?.updated ?? null, isDefault: !record?.arrangement });

// Answers a /api/radial-menu request, or null when the path is not one.
export async function handleRadialMenu(request, env, account) {
	if (new URL(request.url).pathname !== "/api/radial-menu") return null;
	const store = radialMenuStore(env);
	const answer = (record) => Response.json(shown(record), { headers: { "cache-control": "no-store" } });
	if (request.method === "GET") return answer(await store.get(account.id));
	if (request.method === "DELETE") {
		const record = { arrangement: null, updated: new Date().toISOString() };
		await store.put(account.id, record);
		return answer(record);
	}
	if (request.method !== "PUT") return text("method not allowed", 405);
	const body = await request.text();
	if (body.length > MAX_BYTES * 2) return text("the arrangement is too large", 400);
	let parsed;
	try {
		parsed = JSON.parse(body);
	} catch {
		return text("not JSON", 400);
	}
	const checked = validateArrangement(parsed?.arrangement);
	if (!checked.ok) return text(checked.message, 400);
	const record = { arrangement: checked.arrangement, updated: new Date().toISOString() };
	await store.put(account.id, record);
	return answer(record);
}
