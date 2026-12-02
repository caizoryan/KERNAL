// The Worker: static assets, the API, and the two Durable Object classes. Every API route sits in
// `routes` with the auth policy it needs: "public", "account" (signed in), or the least Role the
// caller must hold on the Document in the path (a Role on a Document is changed by its Owner only): "view", "edit" or "owner".
export { DocumentObject } from "./document-object.js";
export { LibraryObject } from "./library-object.js";
import { authenticate, permission, allows } from "./auth.js";

const ROLES = ["view", "edit"];

class HttpError extends Error {
	constructor(status, message) {
		super(message);
		this.status = status;
	}
}

const documentOf = (env, id) => env.DOCUMENT.get(env.DOCUMENT.idFromName(id));
// Mutating routes take JSON only: a page on another site can send a form or text/plain without a preflight, never JSON.
const json = (request) => request.json().catch(() => { throw new HttpError(400, "the body must be JSON"); });
// After Roles or link access changed: each Account with a tab open learns what it may do now.
async function refreshAccess(env, documentId) {
	const document = documentOf(env, documentId);
	for (const account of new Set((await document.viewers()).map((tab) => tab.account))) {
		const role = await permission(env, { id: account }, documentId);
		await document.access(account, role ? allows(role, "edit") : null);
	}
}

// A Transaction or undo the Document refuses is the caller's problem, not the Worker's.
const refused = (promise) => promise.catch((error) => { throw new HttpError(400, error.message); });

const routes = [
	{ method: "GET", path: "/api/health", policy: "public", async handler({ env }) {
		const row = await env.DB.prepare("select count(*) as count from documents").first();
		return Response.json({ ok: true, documents: row.count, count: row.count });
	} },
	{ method: "GET", path: "/api/documents", policy: "account", async handler({ env, account }) {
		const { results } = await env.DB.prepare("select id, name, created, updated, link from documents where owner = ? and deleted_at is null order by created").bind(account.id).all();
		return Response.json({ documents: results });
	} },
	{ method: "POST", path: "/api/documents", policy: "account", async handler({ request, env, account }) {
		const { name } = await json(request);
		if (typeof name !== "string" || !name.trim()) throw new HttpError(400, "a Document needs a name");
		const id = crypto.randomUUID();
		const now = new Date().toISOString();
		await documentOf(env, id).create();
		await env.DB.prepare("insert into documents (id, owner, name, created, updated) values (?, ?, ?, ?, ?)").bind(id, account.id, name.trim(), now, now).run();
		return Response.json({ id, name: name.trim() }, { status: 201 });
	} },
	{ method: "GET", path: "/ws/:id", policy: "view", handler({ request, env, account, params, role, url }) {
		if (request.headers.get("upgrade") !== "websocket") throw new HttpError(426, "expected a WebSocket upgrade");
		const origin = request.headers.get("origin"); // browsers always send it; any page may open a socket to us, so it must be our own
		if (origin && new URL(origin).host !== url.host) throw new HttpError(403, "cross-site WebSocket");
		const viewer = url.searchParams.get("viewer") || crypto.randomUUID();
		const headers = new Headers(request.headers);
		headers.set("x-viewer", JSON.stringify({ viewer, account: account.id, name: account.name, canEdit: allows(role, "edit") }));
		return documentOf(env, params.id).fetch(new Request(request, { headers }));
	} },
	{ method: "POST", path: "/api/documents/:id/transactions", policy: "edit", async handler({ request, env, account, params }) {
		const entry = await refused(documentOf(env, params.id).apply(await json(request), account.id));
		return Response.json({ entry });
	} },
	{ method: "POST", path: "/api/documents/:id/undo", policy: "edit", async handler({ env, account, params }) {
		return Response.json({ entry: await refused(documentOf(env, params.id).undo(account.id)) });
	} },
	{ method: "PUT", path: "/api/documents/:id/roles/:account", policy: "owner", async handler({ request, env, account, params }) {
		const { role } = await json(request);
		if (role !== null && !ROLES.includes(role)) throw new HttpError(400, "a role is view, edit or null");
		const change = role === null
			? env.DB.prepare("delete from roles where document = ? and account = ?").bind(params.id, params.account)
			: env.DB.prepare("insert or replace into roles values (?, ?, ?, ?, ?)").bind(params.id, params.account, role, account.id, new Date().toISOString());
		await change.run().catch(() => { throw new HttpError(404, "no such Account"); });
		await refreshAccess(env, params.id);
		return Response.json({ role });
	} },
	{ method: "PUT", path: "/api/documents/:id/link", policy: "owner", async handler({ request, env, params }) {
		const { link } = await json(request);
		if (!["off", ...ROLES].includes(link)) throw new HttpError(400, "link access is off, view or edit");
		await env.DB.prepare("update documents set link = ? where id = ?").bind(link, params.id).run();
		await refreshAccess(env, params.id);
		return Response.json({ link });
	} },
	{ method: "GET", path: "/api/documents/:id/outputs", policy: "view", async handler({ env, account, params }) {
		return Response.json(await refused(documentOf(env, params.id).getOutputs(account.id, {})));
	} },
].map((route) => ({ ...route, pattern: new RegExp(`^${route.path.replace(/:(\w+)/g, "(?<$1>[^/]+)")}$`) }));

async function handle(request, env, route, match) {
	const url = new URL(request.url);
	if (request.method !== "GET" && !/^application\/json\b/i.test(request.headers.get("content-type") ?? "")) throw new HttpError(415, "send application/json");
	const context = { request, env, url, params: match.groups ?? {} };
	if (route.policy !== "public") {
		context.account = await authenticate(request, env);
		if (!context.account) throw new HttpError(401, "sign in first");
		if (route.policy !== "account") {
			context.role = await permission(env, context.account, context.params.id);
			if (!context.role || !allows(context.role, route.policy)) throw new HttpError(context.role ? 403 : 404, "no such Document for you");
		}
	}
	return route.handler(context);
}

export default {
	async fetch(request, env) {
		const { pathname } = new URL(request.url);
		for (const route of routes) {
			const match = route.method === request.method && route.pattern.exec(pathname);
			if (!match) continue;
			try {
				return await handle(request, env, route, match);
			} catch (error) {
				if (!(error instanceof HttpError)) throw error;
				return Response.json({ error: error.message }, { status: error.status });
			}
		}
		if (pathname.startsWith("/api/") || pathname.startsWith("/ws/")) return Response.json({ error: "not found" }, { status: 404 });
		if (pathname === "/") {
			const url = new URL(request.url);
			url.pathname = "/index.html";
			return env.ASSETS.fetch(new Request(url, request));
		}
		return env.ASSETS.fetch(request);
	},
};
