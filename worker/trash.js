// Trash and handing over (cloud only): the Owner deletes a Document into their trash, restores it
// within 30 days, or hands it to someone with edit. Who may is Access's call (worker/access.js).
//
//   DELETE /api/documents/<id>            moves it to the Owner's trash (Owner only)
//   GET    /api/documents/trash           the caller's trash: [{ id, name, deleted, expires }]
//   POST   /api/documents/<id>/restore    takes it out of the trash (Owner only, within 30 days)
//   POST   /api/documents/<id>/hand-over  { to } a username with edit: they become the Owner, the old Owner keeps edit
//
// A deleted Document is as if it did not exist for everyone (Access and the lists skip it); the
// Document's room closes its connections. After 30 days purgeExpired removes the row, its Roles, its
// preview and the room's content.

import { accessTo, announce } from "./sharing.js";
import { isCloud } from "./identity.js";

export const TRASH_DAYS = 30;
const DAY = 86400000;
const ID = /^[0-9a-f]{32}$/;
const text = (message, status) => new Response(message, { status, headers: { "content-type": "text/plain" } });
const room = (env, id) => env.DOCUMENT.get(env.DOCUMENT.idFromName(id));
const expires = (deleted) => new Date(Date.parse(deleted) + TRASH_DAYS * DAY).toISOString();

// Removes every Document deleted more than 30 days ago, for good. Returns how many.
export async function purgeExpired(env, now = Date.now()) {
	if (!isCloud(env)) return 0;
	const cutoff = new Date(now - TRASH_DAYS * DAY).toISOString();
	const { results } = await env.DB.prepare("SELECT id FROM documents WHERE deleted_at IS NOT NULL AND deleted_at <= ?").bind(cutoff).all();
	for (const { id } of results) {
		await room(env, id).fetch("http://document/purge", { method: "POST" });
		await env.PREVIEWS.delete(id);
		await env.DB.batch([env.DB.prepare("DELETE FROM roles WHERE document = ?").bind(id), env.DB.prepare("DELETE FROM documents WHERE id = ?").bind(id)]);
	}
	return results.length;
}

// The trash and hand over routes; null for any other request.
export async function trashRoutes(request, env, account) {
	const { pathname } = new URL(request.url);
	const { method } = request;
	const match = pathname.match(/^\/api\/documents\/([0-9a-f]{32})(?:\/(restore|hand-over))?$/);
	const isTrash = pathname === "/api/documents/trash" && method === "GET";
	const isAction = match && ((!match[2] && method === "DELETE") || (match[2] && method === "POST"));
	if (!isTrash && !isAction) return null;
	if (!isCloud(env)) return text("the trash is for the cloud", 404);
	const db = env.DB;
	// The trash and restoring are the Owner's managing, like delete and hand-over: never with an API key.
	if (account.apiKey && (isTrash || match?.[2] === "restore")) return text("an API key cannot manage Documents", 403);

	if (isTrash) {
		await purgeExpired(env);
		const { results } = await db.prepare("SELECT id, name, deleted_at AS deleted FROM documents WHERE owner = ? AND deleted_at IS NOT NULL ORDER BY deleted_at DESC, id").bind(account.id).all();
		return Response.json(results.map((row) => ({ ...row, expires: expires(row.deleted) })), { headers: { "cache-control": "no-store" } });
	}

	const [, id, action] = match;
	if (!ID.test(id)) return null;

	if (action === "restore") {
		await purgeExpired(env);
		const row = await db.prepare("SELECT 1 FROM documents WHERE id = ? AND owner = ? AND deleted_at IS NOT NULL").bind(id, account.id).first();
		if (!row) return text("no such Document in your trash", 404);
		await db.prepare("UPDATE documents SET deleted_at = NULL WHERE id = ?").bind(id).run();
		return Response.json({ id });
	}

	const mine = await accessTo(env, id, account);
	if (!mine) return text("no such Document", 404);

	if (!action) {
		if (!mine.can.delete) return text("only the Owner deletes a Document", 403);
		await db.prepare("UPDATE documents SET deleted_at = ? WHERE id = ?").bind(new Date().toISOString(), id).run();
		await room(env, id).fetch("http://document/deleted", { method: "POST" });
		return Response.json({ id, expires: expires(new Date().toISOString()) });
	}

	// hand-over
	if (!mine.can.handOver) return text("only the Owner hands a Document over", 403);
	const body = await request.json().catch(() => ({}));
	const to = String(body.to ?? "").trim();
	const found = await db.prepare('SELECT r.account AS id, r.role AS role FROM roles r JOIN "user" u ON u.id = r.account WHERE r.document = ? AND u.username = ?').bind(id, to).first();
	if (!found) return text("they have no Role on this Document", 404);
	if (found.role !== "edit") return text("a Document is handed to someone with edit", 400);
	const now = new Date().toISOString();
	await db.batch([
		db.prepare("DELETE FROM roles WHERE document = ? AND account = ?").bind(id, found.id),
		db.prepare("UPDATE documents SET owner = ? WHERE id = ?").bind(found.id, id),
		db.prepare("INSERT INTO roles (document, account, role, given_by, created) VALUES (?, ?, 'edit', ?, ?)").bind(id, account.id, found.id, now),
	]);
	// Both keep edit in any open room; the Owner never has a Role there, so the new one is told "edit".
	await announce(env, id, found.id, "edit");
	await announce(env, id, account.id, "edit");
	return Response.json({ id, owner: to });
}
