// The Worker: static assets, the API, and the two Durable Object classes. Every API route sits in
// `routes` with the auth policy it needs: "public", "account" (signed in), or the least Role the
// caller must hold on the Document in the path (a Role on a Document is changed by its Owner only): "view", "edit" or "owner".
export { DocumentObject } from "./document-object.js";
export { LibraryObject } from "./library-object.js";
import { authenticate, permission, allows } from "./auth.js";
import { createVersions } from "./versions.js";
import coreBundle from "./core-bundle.json";

const ROLES = ["view", "edit"];

class HttpError extends Error {
	constructor(status, message) {
		super(message);
		this.status = status;
	}
}

const documentOf = (env, id) => env.DOCUMENT.get(env.DOCUMENT.idFromName(id));
// Mutating routes take JSON only: a page on another site can send a form or text/plain without a preflight, never JSON.
const json = (request) => request.json().then((body) => { if (body === null || typeof body !== "object" || Array.isArray(body)) throw new Error(); return body; }).catch(() => { throw new HttpError(400, "the body must be a JSON object"); });
const libraryOf = (env, account) => env.LIBRARY.get(env.LIBRARY.idFromName(account.name)); // an Account's Library is named by the Account's name, which is also the owner of its components

const stores = new WeakMap();
const versionsOf = (env) => {
	if (!stores.has(env.COMPONENT_FILES)) stores.set(env.COMPONENT_FILES, createVersions(env.COMPONENT_FILES));
	return stores.get(env.COMPONENT_FILES);
};
// Core ships with the app (ADR 0024): published once per isolate (a no-op when R2 already holds it). A failure is
// logged and tried again in half a minute; it never fails a request that does not need Core.
let coreReady = false;
let coreRetryAt = 0;
async function ensureCore(env) {
	if (coreReady || Date.now() < coreRetryAt) return;
	try {
		await versionsOf(env).publishCore(coreBundle);
		coreReady = true;
	} catch (error) {
		console.error("publishing Core failed", error);
		coreRetryAt = Date.now() + 30_000;
	}
}

const TYPES = { js: "text/javascript", mjs: "text/javascript", json: "application/json", svg: "image/svg+xml", css: "text/css", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", otf: "font/otf", glsl: "text/plain", md: "text/plain", txt: "text/plain" };
const TEXTUAL = /^(text\/|application\/json|image\/svg)/;
const mimeOf = (path) => {
	const type = Object.hasOwn(TYPES, path.split(".").at(-1)) ? TYPES[path.split(".").at(-1)] : "application/octet-stream";
	return TEXTUAL.test(type) ? `${type}; charset=utf-8` : type;
};
const fromBase64 = (base64) => {
	try {
		return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
	} catch {
		throw new HttpError(400, "base64 is not valid");
	}
};

// What a Library command takes from the query (reads) or the JSON body (writes).
const reads = { ls: (q) => [q.get("path") ?? ""], find: (q) => [q.get("pattern"), q.get("path") ?? ""], read: (q) => [q.get("path")], zip: (q) => [q.get("path")] };
const writes = { write: (b) => [b.path, typeof b.base64 === "string" ? fromBase64(b.base64) : b.text], mkdir: (b) => [b.path], cp: (b) => [b.from, b.to], mv: (b) => [b.from, b.to], rm: (b) => [b.path], duplicate: (b) => [b.source, b.name], publish: (b) => [b.name, b.manifest] };

const heldBy = async (env, id) => (await documentOf(env, id).read()).document.components ?? {};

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
	// Everything a page needs to start, in one call: who is signed in, who they trust, the component versions Core
	// offers (name -> { version, manifest }), and either the Documents they own or, with ?document=<id>, that
	// Document's name and their Role on it (null when they have none).
	{ method: "GET", path: "/api/bootstrap", policy: "account", async handler({ env, account, url }) {
		const versions = versionsOf(env);
		const core = {};
		for (const [name, version] of Object.entries(await versions.coreHeads())) core[name] = { version, manifest: (await versions.get(version))?.manifest ?? null };
		const { results: trust } = await env.DB.prepare("select trusted from trust where account = ? order by created").bind(account.id).all();
		const body = { account, mode: env.MODE, trusted: trust.map((row) => row.trusted), core };
		const id = url.searchParams.get("document");
		if (id === null) body.documents = (await env.DB.prepare("select id, name, created, updated, link from documents where owner = ? and deleted_at is null order by created").bind(account.id).all()).results;
		else {
			const role = await permission(env, account, id);
			const row = role && (await env.DB.prepare("select name from documents where id = ?").bind(id).first());
			body.document = row ? { id, name: row.name, role } : null;
		}
		return Response.json(body);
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
	{ method: "GET", path: "/versions/:id/*path", policy: "public", async handler({ env, params }) {
		const bytes = await versionsOf(env).file(params.id, params.path);
		if (bytes === null) throw new HttpError(404, "no such file");
		// A version never changes, so its files are cached for good; none may run as a page of ours.
		return new Response(bytes, { headers: { "content-type": mimeOf(params.path), "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox" } });
	} },
	{ method: "GET", path: "/api/library/:command", policy: "account", async handler({ env, account, params, url }) {
		if (!Object.hasOwn(reads, params.command)) throw new HttpError(404, "no such Library command");
		const result = await refused(libraryOf(env, account)[params.command](...reads[params.command](url.searchParams)));
		return params.command === "zip" ? new Response(result, { headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="${url.searchParams.get("path").replace("/", "-")}.zip"` } }) : Response.json({ result });
	} },
	{ method: "POST", path: "/api/library/:command", policy: "account", async handler({ request, env, account, params }) {
		if (!Object.hasOwn(writes, params.command)) throw new HttpError(404, "no such Library command");
		return Response.json({ result: await refused(libraryOf(env, account)[params.command](...writes[params.command](await json(request)))) });
	} },
	// The components a Document holds, each with whether this Account runs it (ADR 0023): Core's, its own and those of
	// Accounts it trusts. The maker of a version is the owner of the name it was published under.
	{ method: "GET", path: "/api/documents/:id/components", policy: "view", async handler({ env, account, params }) {
		const versions = versionsOf(env);
		const { results } = await env.DB.prepare("select trusted from trust where account = ?").bind(account.id).all();
		const trusted = new Set(results.map((row) => row.trusted));
		const components = await Promise.all(Object.entries(await heldBy(env, params.id)).map(async ([name, version]) => {
			const record = await versions.get(version);
			const owner = record?.name.split("/")[0] ?? null;
			return { name, version, owner, manifest: record?.manifest ?? null, trusted: owner === "core" || owner === account.name || trusted.has(owner) };
		}));
		return Response.json({ components });
	} },
	// Makes the Document hold `name` at `version` as one Transaction (so it undoes): a new component or an update along its
	// version tree. Without `version`, the Draft of `name` is published first, with `manifest`.
	{ method: "POST", path: "/api/documents/:id/components", policy: "edit", async handler({ request, env, account, params }) {
		const { name, version, manifest } = await json(request);
		let id = version;
		if (id === undefined) id = (await refused(libraryOf(env, account).publish(name, manifest))).id;
		else if ((await versionsOf(env).get(id))?.name !== name) throw new HttpError(400, `no version ${id} of ${name}`);
		const held = await heldBy(env, params.id);
		if (Object.hasOwn(held, name) && held[name] === id) return Response.json({ name, version: id });
		const known = Object.hasOwn(held, name);
		const operation = { type: known ? "set" : "insert", path: ["components", name], value: id };
		const entry = await refused(documentOf(env, params.id).apply({ name: `${known ? "update" : "add"} ${name}`, operations: [operation] }, account.id));
		return Response.json({ name, version: id, entry });
	} },
	// The version a Document holds of a component and the versions made from it, to update along.
	{ method: "GET", path: "/api/documents/:id/components/:owner/:name/versions", policy: "view", async handler({ env, params }) {
		const all = await heldBy(env, params.id);
		const held = Object.hasOwn(all, `${params.owner}/${params.name}`) ? all[`${params.owner}/${params.name}`] : null;
		if (!held) throw new HttpError(404, "the Document does not hold that component");
		const descendants = (await versionsOf(env).descendants(held)).map(({ id, name, parent, created }) => ({ id, name, parent, created }));
		return Response.json({ held, descendants });
	} },
	{ method: "GET", path: "/api/trust", policy: "account", async handler({ env, account }) {
		const { results } = await env.DB.prepare("select trusted from trust where account = ? order by created").bind(account.id).all();
		return Response.json({ trusted: results.map((row) => row.trusted) });
	} },
	{ method: "POST", path: "/api/trust", policy: "account", async handler({ request, env, account }) {
		const { account: trusted } = await json(request);
		if (typeof trusted !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(trusted) || trusted === "core") throw new HttpError(400, "trust names an Account");
		await env.DB.prepare("insert or ignore into trust values (?, ?, ?)").bind(account.id, trusted, new Date().toISOString()).run();
		return Response.json({ trusted });
	} },
	{ method: "DELETE", path: "/api/trust/:trusted", policy: "account", async handler({ env, account, params }) {
		await env.DB.prepare("delete from trust where account = ? and trusted = ?").bind(account.id, params.trusted).run();
		return Response.json({ trusted: null });
	} },
].map((route) => ({ ...route, pattern: new RegExp(`^${route.path.replace(/:(\w+)/g, "(?<$1>[^/]+)").replace(/\*(\w+)/, "(?<$1>.+)")}$`) }));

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
				await ensureCore(env);
				return await handle(request, env, route, match);
			} catch (error) {
				if (!(error instanceof HttpError)) throw error;
				return Response.json({ error: error.message }, { status: error.status });
			}
		}
		if (/^\/(api|ws|versions)\//.test(pathname)) return Response.json({ error: "not found" }, { status: 404 });
		if (pathname === "/" || /^\/d\/[^/]+$/.test(pathname)) { // the shell page; /d/<id> is a Document, opened by app/main.js
			const url = new URL(request.url);
			url.pathname = "/index.html";
			return env.ASSETS.fetch(new Request(url, request));
		}
		return env.ASSETS.fetch(request);
	},
};
