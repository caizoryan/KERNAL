// API keys (cloud only): how an agent, or a Local server syncing an Account, acts as that Account.
//
//   Format   lpk_<43 URL-safe characters>   (256 random bits). Shown once, when made.
//   Header   Authorization: Bearer lpk_...
//   Stored   only the SHA-256 hash (hex) and the first 8 characters (to tell keys apart in a list), in D1's api_keys.
//   Revoked  the row is deleted: the key is unknown from the next request.
//
// A key may create Documents, view and edit at its Account's Role, and use the Account's Library. It
// can never manage (Access, worker/access.js): no adding or removing people, link access, handing
// over, deleting, and no keys (the routes below refuse a request made with a key).
//
//   GET    /api/keys         the caller's keys: [{ id, name, prefix, created, lastUsed }]
//   POST   /api/keys         { name } makes one: 201 { id, name, prefix, created, key }  (`key` only here)
//   DELETE /api/keys/<id>    revokes it: { revoked: id }
//
// Better Auth 1.7's own API-key plugin is a separate package (@better-auth/api-key) that this project
// does not depend on; the table and checks here are small and give the same behaviour.

import { isCloud } from "./identity.js";
import { createShortMemory } from "./short-memory.js";

export const KEY_PREFIX = "lpk_";
const MAX_KEYS = 20;
const NAME = 60;
const TOUCH_EVERY = 60_000; // ms between writes of a key's last-used time

const text = (message, status) => new Response(message, { status, headers: { "content-type": "text/plain" } });
const hex = (bytes) => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

export const hashKey = async (key) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)));

export function newKey() {
	const bytes = crypto.getRandomValues(new Uint8Array(32));
	return KEY_PREFIX + btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

// The key a request carries, or null: `Authorization: Bearer lpk_...`.
export function keyOf(request) {
	const match = (request.headers.get("authorization") ?? "").match(/^Bearer\s+(\S+)$/i);
	return match && match[1].startsWith(KEY_PREFIX) ? match[1] : null;
}

// The Account a key acts as ({ id, username }), or null for one that is unknown, revoked, or whose
// Account has no username yet.
//
// Answers are remembered for KEY_MEMORY ms in this isolate (by the key's hash), so an agent's burst of
// calls reads D1 once. Revoking a key through this Worker forgets it at once on that isolate; on any
// other, a revoked key still works for up to KEY_MEMORY (60 s) at most. Unknown keys are not remembered.
const KEY_MEMORY = 60_000;
const remembered = createShortMemory({ ttl: KEY_MEMORY }); // key hash → Account

export async function accountForKey(env, key) {
	const hash = await hashKey(key);
	const seen = remembered.get(hash);
	if (seen) return seen;
	const account = await lookUpKey(env, hash);
	if (account) remembered.set(hash, account);
	return account;
}

async function lookUpKey(env, hash) {
	const row = await env.DB.prepare('SELECT k.id AS id, k.last_used AS lastUsed, u.id AS account, u.username AS username FROM api_keys k JOIN "user" u ON u.id = k.account WHERE k.hash = ?').bind(hash).first();
	if (!row?.username) return null;
	if (!row.lastUsed || Date.now() - Date.parse(row.lastUsed) > TOUCH_EVERY) {
		await env.DB.prepare("UPDATE api_keys SET last_used = ? WHERE id = ?").bind(new Date().toISOString(), row.id).run();
	}
	return { id: row.account, username: row.username };
}

export async function listKeys(env, account) {
	const { results } = await env.DB.prepare("SELECT id, name, prefix, created, last_used AS lastUsed FROM api_keys WHERE account = ? ORDER BY created, id").bind(account.id).all();
	return results;
}

// The /api/keys routes; null for any other request. `account.apiKey` is set when the caller came with a key.
export async function keyRoutes(request, env, account) {
	const match = new URL(request.url).pathname.match(/^\/api\/keys(?:\/([0-9a-f]{32}))?$/);
	if (!match) return null;
	if (!isCloud(env)) return text("API keys are for the cloud", 404);
	if (account.apiKey) return text("an API key cannot manage API keys", 403);
	const { method } = request;
	const id = match[1];

	if (!id && method === "GET") return Response.json(await listKeys(env, account), { headers: { "cache-control": "no-store" } });
	if (!id && method === "POST") {
		const body = await request.json().catch(() => ({}));
		const name = String(body.name ?? "").trim().slice(0, NAME);
		if (!name) return text("a key needs a name", 400);
		if ((await listKeys(env, account)).length >= MAX_KEYS) return text(`at most ${MAX_KEYS} keys; revoke one first`, 409);
		const key = newKey();
		const made = { id: hex(crypto.getRandomValues(new Uint8Array(16))), name, prefix: key.slice(0, KEY_PREFIX.length + 4), created: new Date().toISOString() };
		await env.DB.prepare("INSERT INTO api_keys (id, account, name, prefix, hash, created) VALUES (?, ?, ?, ?, ?, ?)").bind(made.id, account.id, made.name, made.prefix, await hashKey(key), made.created).run();
		return Response.json({ ...made, key }, { status: 201, headers: { "cache-control": "no-store" } });
	}
	if (id && method === "DELETE") {
		const result = await env.DB.prepare("DELETE FROM api_keys WHERE id = ? AND account = ?").bind(id, account.id).run();
		remembered.clear();
		return result.meta.changes ? Response.json({ revoked: id }) : text("no such key", 404);
	}
	return text("method not allowed", 405);
}
