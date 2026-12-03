// Document metadata and collaboration routes. D1 owns Roles and the active owner; the room updates its open Viewers.
import { allows, permission } from "./auth.js";
import { documentName, documentOf } from "./data.js";
import { HttpError, json } from "./http.js";

const roles = ["view", "edit"];
const cutoff = () => new Date(Date.now() - 30 * 86400_000).toISOString();
const person = (env, who) => typeof who === "string" && who.trim()
	? env.DB.prepare('select id, username as name from "user" where username = ? or email = ? collate nocase and username is not null order by username = ? desc limit 1').bind(who.trim(), who.trim(), who.trim()).first()
	: null;

export const isGuest = (id) => id.startsWith("guest:");
export async function refreshAccess(env, id) {
	const document = documentOf(env, id);
	const accounts = await document.connectedAccounts();
	await Promise.all(accounts.map(async (account) => {
		const role = await permission(env, isGuest(account) ? null : { id: account }, id);
		const peerRole = isGuest(account) ? null : await permission(env, { id: account, apiKey: true }, id);
		await document.access(account, role ? allows(role, "edit") : null, peerRole ? allows(peerRole, "edit") : null);
	}));
}

function checkRole(role) {
	if (!roles.includes(role)) throw new HttpError(400, "a Role is view or edit");
}

export const sharingRoutes = [
	{ method: "GET", path: "/api/documents/:id/people", policy: "edit", async handler({ env, account, params, role }) {
		const metadata = await env.DB.prepare('select d.owner, u.username as name, d.link, (select role from roles where document = d.id and account = ?2) as assigned from documents d join "user" u on u.id = d.owner where d.id = ?1').bind(params.id, account.id).first();
		if (account.apiKey || (metadata.owner !== account.id && metadata.assigned !== "edit")) throw new HttpError(403, "you need an edit Role to share");
		const { results: people } = await env.DB.prepare('select r.account as id, u.username as name, r.role, g.username as givenBy from roles r join "user" u on u.id = r.account join "user" g on g.id = r.given_by where r.document = ? order by u.username').bind(params.id).all();
		return Response.json({ owner: { id: metadata.owner, name: metadata.name }, role, link: metadata.link, people });
	} },
	{ method: "POST", path: "/api/documents/:id/people", policy: "edit", async handler({ env, account, params, request }) {
		if (account.apiKey) throw new HttpError(403, "an API key cannot share a Document");
		const { who, role } = await json(request);
		checkRole(role);
		const target = await person(env, who);
		if (!target) throw new HttpError(404, "no such Account");
		const now = new Date().toISOString();
		const result = await env.DB.prepare(`insert or ignore into roles (document, account, role, given_by, created)
			select d.id, ?2, ?3, ?4, ?5 from documents d where d.id = ?1 and d.deleted_at is null and d.owner <> ?2
			and (d.owner = ?4 or exists (select 1 from roles where document = d.id and account = ?4 and role = 'edit'))`)
			.bind(params.id, target.id, role, account.id, now).run();
		if (!result.meta.changes) throw new HttpError(409, "the Account already has access, or your access changed");
		await refreshAccess(env, params.id);
		return Response.json({ ...target, role }, { status: 201 });
	} },
	{ method: "PUT", path: "/api/documents/:id/roles/:account", policy: "owner", async handler({ request, env, account, params }) {
		const { role } = await json(request);
		if (role !== null) checkRole(role);
		const owner = "exists (select 1 from documents where id = ?1 and owner = ?3 and deleted_at is null)";
		if (role === null) {
			await env.DB.prepare(`delete from roles where document = ?1 and account = ?2 and ${owner}`).bind(params.id, params.account, account.id).run();
		} else {
			const target = await env.DB.prepare('select id from "user" where id = ? and username is not null').bind(params.account).first();
			if (!target) throw new HttpError(404, "no such Account");
			if (target.id === account.id) throw new HttpError(400, "the Owner already has access");
			await env.DB.prepare(`insert or replace into roles (document, account, role, given_by, created)
				select ?1, ?2, ?4, ?3, ?5 where ${owner}`).bind(params.id, target.id, account.id, role, new Date().toISOString()).run();
		}
		await refreshAccess(env, params.id);
		return Response.json({ role });
	} },
	{ method: "PUT", path: "/api/documents/:id/link", policy: "owner", async handler({ request, env, account, params }) {
		const { link } = await json(request);
		if (!["off", ...roles].includes(link)) throw new HttpError(400, "link access is off, view or edit");
		const result = await env.DB.prepare("update documents set link = ? where id = ? and owner = ? and deleted_at is null").bind(link, params.id, account.id).run();
		if (!result.meta.changes) throw new HttpError(404, "no such Document");
		await refreshAccess(env, params.id);
		return Response.json({ link });
	} },
	{ method: "PATCH", path: "/api/documents/:id", policy: "edit", async handler({ env, request, params }) {
		const name = documentName((await json(request)).name);
		const result = await env.DB.prepare("update documents set name = ?, updated = ? where id = ? and deleted_at is null").bind(name, new Date().toISOString(), params.id).run();
		if (!result.meta.changes) throw new HttpError(404, "no such Document");
		return Response.json({ id: params.id, name });
	} },
	{ method: "GET", path: "/api/documents/trash", policy: "session", async handler({ env, account }) {
		const { results } = await env.DB.prepare("select id, name, deleted_at as deleted from documents where owner = ? and deleted_at > ? order by deleted_at desc").bind(account.id, cutoff()).all();
		return Response.json({ documents: results.map((row) => ({ ...row, expires: new Date(Date.parse(row.deleted) + 30 * 86400_000).toISOString() })) });
	} },
	{ method: "DELETE", path: "/api/documents/:id", policy: "owner", async handler({ env, account, params }) {
		const deleted = new Date().toISOString();
		const result = await env.DB.prepare("update documents set deleted_at = ? where id = ? and owner = ? and deleted_at is null").bind(deleted, params.id, account.id).run();
		if (!result.meta.changes) throw new HttpError(404, "no such Document");
		await refreshAccess(env, params.id);
		return Response.json({ id: params.id, deleted });
	} },
	{ method: "POST", path: "/api/documents/:id/restore", policy: "session", async handler({ env, account, params }) {
		const result = await env.DB.prepare("update documents set deleted_at = null where id = ? and owner = ? and deleted_at > ?").bind(params.id, account.id, cutoff()).run();
		if (!result.meta.changes) throw new HttpError(404, "no such Document in your trash");
		return Response.json({ id: params.id });
	} },
	{ method: "POST", path: "/api/documents/:id/hand-over", policy: "owner", async handler({ env, account, params, request }) {
		const target = await person(env, (await json(request)).to);
		if (!target || target.id === account.id) throw new HttpError(404, "no such Account with edit");
		const db = env.DB;
		const changed = "exists (select 1 from documents where id = ?1 and owner = ?2 and deleted_at is null)";
		const able = "exists (select 1 from roles where document = ?1 and account = ?2 and role = 'edit')";
		const handedAt = new Date().toISOString();
		const results = await db.batch([
			db.prepare(`insert into roles (document, account, role, given_by, created) select ?1, ?3, 'edit', ?2, ?4
				where ${able} and exists (select 1 from documents where id = ?1 and owner = ?3 and deleted_at is null)`)
				.bind(params.id, target.id, account.id, handedAt),
			db.prepare(`update documents set owner = ?2 where id = ?1 and owner = ?3 and deleted_at is null and ${able}`).bind(params.id, target.id, account.id),
			db.prepare(`delete from roles where document = ?1 and account = ?2 and ${changed}`).bind(params.id, target.id),
		]);
		if (!results[1].meta.changes) throw new HttpError(400, "a Document can only be handed to someone with edit");
		await refreshAccess(env, params.id);
		return Response.json({ id: params.id, owner: target.name });
	} },
];
