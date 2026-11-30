// Sharing: Roles in D1 (cloud only) and the routes that manage them. Who may do what is Access's
// call (worker/access.js); this file looks up the facts for it, and tells the Document's object when
// a Role changes so an open connection is updated or closed at once.
//
//   GET    /api/documents/shared                  Documents shared with the caller: [{ id, name, created, updated, owner, role }]
//   GET    /api/documents/<id>/people             { owner, you: { role }, people: [{ username, role, givenBy }] }  (needs edit)
//   POST   /api/documents/<id>/people             { who, role } `who` a username or an email; adds (needs addPeople)
//   PATCH  /api/documents/<id>/people/<username>  { role } changes a Role (Owner only)
//   DELETE /api/documents/<id>/people/<username>  removes a person (Owner only)
//   GET    /api/documents/<id>/access             { link, role, canEdit, signedIn } for anyone who may view, signed out included
//   PUT    /api/documents/<id>/link               { link } "off", "view" or "edit": the Owner only (link access)
//
// Local mode has one Account that owns everything: nothing here is routed and accessTo allows all.

import { access } from "./access.js";
import { documentStore } from "./document-store.js";
import { branchRow, visibleBranchRows } from "./branch-metadata.js";
import { isCloud } from "./identity.js";
import { syncOf } from "./account-sync.js";

const text = (message, status) => new Response(message, { status, headers: { "content-type": "text/plain" } });
const ROLES = ["view", "edit"];
const LINKS = ["off", "view", "edit"];

// What `account` may do with Document `id`: { owner: boolean, role, can } (can: Access's answer), or
// null when the Document does not exist or they may not even view it (a 404 for them either way).
// In Local mode the room, not the index, says a Document does not exist (the websocket gets "no Document").
export const accessToOrLocal = async (env, id, account, options) => (isCloud(env) ? accessTo(env, id, account, options) : { owner: true, role: "edit", link: "off", can: access({ owner: true, signedIn: true }) });

// `account` is null for someone signed out (who may still view through a link). An API key is an
// Account with `apiKey: true` (identify, worker/identity.js): it never gains access through a link,
// whatever the caller passes. A caller also cannot use link access for an id the server derived.
export async function accessTo(env, id, account, { allowLink = true } = {}) {
	if (!isCloud(env)) return account && (await documentStore(env).owns(id, account.id)) ? { owner: true, role: "edit", link: "off", can: access({ owner: true, signedIn: true }) } : null;
	const row = await env.DB.prepare("SELECT d.owner AS owner, d.link AS link, r.role AS role FROM documents d LEFT JOIN roles r ON r.document = d.id AND r.account = ? WHERE d.id = ? AND d.deleted_at IS NULL").bind(account?.id ?? null, id).first();
	if (!row) return null;
	const apiKey = account?.apiKey === true;
	const owner = Boolean(account) && row.owner === account.id;
	const link = allowLink && !apiKey ? row.link : "off";
	const can = access({ owner, role: row.role, link, signedIn: Boolean(account), apiKey });
	return can.view ? { owner, role: owner ? "edit" : row.role, link, can } : null;
}

// The Roles of an Account: the Documents shared with them, newest first.
export async function listShared(env, account) {
	if (!isCloud(env)) return (await syncOf(env)?.sharedList()) ?? []; // a Local server shows what the cloud last said
	const { results } = await env.DB.prepare(
		'SELECT d.id AS id, d.name AS name, d.created AS created, d.updated AS updated, d.branched_from, u.username AS owner, r.role AS role FROM roles r JOIN documents d ON d.id = r.document JOIN "user" u ON u.id = d.owner WHERE r.account = ? AND d.deleted_at IS NULL ORDER BY r.created DESC, d.id'
	).bind(account.id).all();
	return visibleBranchRows(documentStore(env), results.map(branchRow), account);
}

// Tells the Document's room an Account's Role is now `role` (null: none), so open connections follow.
export function announce(env, id, accountId, role) {
	return env.DOCUMENT.get(env.DOCUMENT.idFromName(id)).fetch("http://document/access", { method: "POST", body: JSON.stringify({ account: accountId, role }) });
}

// Tells the Document's room its link access is now `link`, so connections gained by a link follow.
export function announceLink(env, id, link) {
	return env.DOCUMENT.get(env.DOCUMENT.idFromName(id)).fetch("http://document/access", { method: "POST", body: JSON.stringify({ link }) });
}

// What the Board needs to say about itself: how the caller is here, and whether signing in would let them edit.
export const accessSummary = (mine, account) => ({ link: mine.link, role: mine.owner ? "owner" : mine.role, canEdit: mine.can.edit, signedIn: Boolean(account) });

// The /people routes; null for any other request. `access` is the caller's accessTo for this Document.
export async function sharingRoutes(request, env, account) {
	const { pathname } = new URL(request.url);
	const { method } = request;
	if (pathname === "/api/documents/shared" && method === "GET") return Response.json(await listShared(env, account), { headers: { "cache-control": "no-store" } });

	const linked = pathname.match(/^\/api\/documents\/([0-9a-f]{32})\/link$/);
	if (linked && (method === "PUT" || method === "PATCH")) {
		if (!isCloud(env)) return text("link access is for the cloud", 404);
		const mine = await accessTo(env, linked[1], account);
		if (!mine) return text("no such Document", 404);
		if (!mine.can.setLinkAccess) return text("only the Owner changes link access", 403);
		const { link } = await request.json().catch(() => ({}));
		if (!LINKS.includes(link)) return text("link access is off, view or edit", 400);
		await env.DB.prepare("UPDATE documents SET link = ? WHERE id = ?").bind(link, linked[1]).run();
		await announceLink(env, linked[1], link);
		return Response.json({ link });
	}

	const match = pathname.match(/^\/api\/documents\/([0-9a-f]{32})\/people(?:\/([^/]+))?$/);
	if (!match) return null;
	if (!isCloud(env)) return text("sharing is for the cloud", 404);
	const [, id, name] = match;
	const mine = await accessTo(env, id, account);
	if (!mine) return text("no such Document", 404);
	const db = env.DB;

	if (!name && method === "GET") {
		if (!mine.can.addPeople) return text("you cannot see who has access", 403);
		const owner = await db.prepare('SELECT u.username AS username FROM documents d JOIN "user" u ON u.id = d.owner WHERE d.id = ?').bind(id).first();
		const { results } = await db
			.prepare('SELECT u.username AS username, r.role AS role, g.username AS givenBy FROM roles r JOIN "user" u ON u.id = r.account JOIN "user" g ON g.id = r.given_by WHERE r.document = ? ORDER BY r.created, u.username')
			.bind(id)
			.all();
		return Response.json({ owner: owner.username, you: { role: mine.owner ? "owner" : mine.role }, link: mine.link, people: results });
	}

	const body = await request.json().catch(() => ({}));
	if (!name && method === "POST") {
		if (!mine.can.addPeople) return text("you cannot add people", 403);
		if (!ROLES.includes(body.role)) return text("a Role is view or edit", 400);
		const who = String(body.who ?? "").trim();
		const found = await db.prepare('SELECT id, username FROM "user" WHERE username = ? OR lower(email) = lower(?)').bind(who, who).first();
		if (!found?.username) return text("no such Account", 404);
		if (found.id === account.id || (await db.prepare("SELECT 1 FROM documents WHERE id = ? AND owner = ?").bind(id, found.id).first())) return text("the Owner already has everything", 400);
		if (await db.prepare("SELECT 1 FROM roles WHERE document = ? AND account = ?").bind(id, found.id).first()) return text("they already have a Role; the Owner can change it", 409);
		await db.prepare("INSERT INTO roles (document, account, role, given_by, created) VALUES (?, ?, ?, ?, ?)").bind(id, found.id, body.role, account.id, new Date().toISOString()).run();
		await announce(env, id, found.id, body.role);
		return Response.json({ username: found.username, role: body.role, givenBy: account.username }, { status: 201 });
	}

	if (name && (method === "PATCH" || method === "DELETE")) {
		if (!mine.can.removePeople) return text("only the Owner changes Roles or removes people", 403);
		const found = await db.prepare('SELECT r.account AS id FROM roles r JOIN "user" u ON u.id = r.account WHERE r.document = ? AND u.username = ?').bind(id, decodeURIComponent(name)).first();
		if (!found) return text("they have no Role here", 404);
		if (method === "DELETE") {
			await db.prepare("DELETE FROM roles WHERE document = ? AND account = ?").bind(id, found.id).run();
			await announce(env, id, found.id, null);
			return Response.json({ removed: decodeURIComponent(name) });
		}
		if (!ROLES.includes(body.role)) return text("a Role is view or edit", 400);
		await db.prepare("UPDATE roles SET role = ? WHERE document = ? AND account = ?").bind(body.role, id, found.id).run();
		await announce(env, id, found.id, body.role);
		return Response.json({ username: decodeURIComponent(name), role: body.role });
	}
	return text("method not allowed", 405);
}
