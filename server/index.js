// The Worker: static assets, the API, and the two Durable Object classes. Every API route sits in
// `routes` with the auth policy it needs: "public", "account" (signed in), or the least Role the
// caller must hold on the Document in the path (a Role on a Document is changed by its Owner only): "view", "edit" or "owner".
export { DocumentObject } from "./document-object.js";
export { LibraryObject } from "./library-object.js";
import { authenticate, permission, allows, authHandler, accountRoutes } from "./auth.js";
import { createDocument, documentOf, heldBy, libraryOf, listDocuments, versionsOf } from "./data.js";
import { HttpError, json, fromBase64 } from "./http.js";
import { sharingRoutes } from "./sharing.js";
import { mediaRoutes } from "./media.js";
import { handleMcp } from "./mcp.js";
import { historyPosition } from "./history.js";
import { historyRoutes } from "./history-routes.js";
import { configured } from "./cloud.js";
import { localRow, openLocalDocument, syncDocumentRoutes } from "./sync-documents.js";
import { syncRoutes } from "./sync.js";
import { librarySyncRoutes, readPinnedVersion } from "./library-sync.js";
import coreBundle from "./core-bundle.json";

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
// What a Library command takes from the query (reads) or the JSON body (writes).
const reads = { ls: (q) => [q.get("path") ?? ""], find: (q) => [q.get("pattern"), q.get("path") ?? ""], read: (q) => [q.get("path")], zip: (q) => [q.get("path")] };
const writes = { write: (b) => [b.path, typeof b.base64 === "string" ? fromBase64(b.base64) : b.text], mkdir: (b) => [b.path], cp: (b) => [b.from, b.to], mv: (b) => [b.from, b.to], rm: (b) => [b.path], duplicate: (b) => [b.source, b.name], publish: (b) => [b.name, b.manifest] };

// A Transaction or undo the Document refuses is the caller's problem, not the Worker's.
const refused = (promise) => promise.catch((error) => { throw new HttpError(400, error.message); });

const routes = [
	...accountRoutes,
	...sharingRoutes,
	...mediaRoutes,
	...historyRoutes,
	...syncRoutes,
	...syncDocumentRoutes,
	...librarySyncRoutes,
	...["GET", "POST", "DELETE"].map((method) => ({
		method, path: "/mcp", policy: "account",
		handler({ request, env, account }) {
			if (env.MODE !== "local" && !account.apiKey) throw new HttpError(403, "use an API key to connect to MCP");
			const origin = request.headers.get("origin");
			if (origin && origin !== new URL(request.url).origin) throw new HttpError(403, "cross-site MCP request");
			return handleMcp(request, env, account);
		},
	})),
	{ method: "GET", path: "/api/health", policy: "public", async handler({ env }) {
		const row = await env.DB.prepare("select count(*) as count from documents").first();
		return Response.json({ ok: true, documents: row.count, count: row.count });
	} },
	// Everything a page needs to start, in one call: who is signed in, who they trust, the component versions Core
	// offers (name -> { version, manifest }), and either the Documents they own or, with ?document=<id>, that
	// Document's name and their Role on it (null when they have none).
	{ method: "GET", path: "/api/bootstrap", policy: "identity", async handler({ env, account, url }) {
		const versions = versionsOf(env);
		const coreEntries = await Promise.all(
			Object.entries(await versions.coreHeads()).map(async ([name, version]) => [name, { version, manifest: (await versions.get(version))?.manifest ?? null }]),
		);
		const core = Object.fromEntries(coreEntries);
		const trust = account ? (await env.DB.prepare("select trusted from trust where account = ? order by created").bind(account.id).all()).results : [];
		const body = { account, mode: env.MODE, cloudSync: configured(env), trusted: trust.map((row) => row.trusted), core };
		const id = url.searchParams.get("document");
		if (id === null) {
			if (!account) throw new HttpError(401, "sign in first");
			body.documents = await listDocuments(env, account);
		}
		else {
			if (configured(env)) {
				try {
					const result = await openLocalDocument(env, id);
					if (result?.fork) body.fork = result.fork;
				} catch (error) {
					if (!(await localRow(env, id))) throw error;
				}
			}
			const role = await permission(env, account, id);
			const row = role && (await env.DB.prepare("select name from documents where id = ?").bind(id).first());
			body.document = row ? { id, name: row.name, role } : null;
		}
		return Response.json(body);
	} },
	{ method: "GET", path: "/new", policy: "account", async handler({ env, account, url }) {
		const created = await createDocument(env, account, "Untitled");
		return Response.redirect(new URL(`/d/${created.id}`, url), 302);
	} },
	{ method: "GET", path: "/api/documents", policy: "account", async handler({ env, account }) {
		return Response.json({ documents: await listDocuments(env, account) });
	} },
	{ method: "POST", path: "/api/documents", policy: "account", async handler({ request, env, account }) {
		return Response.json(await createDocument(env, account, (await json(request)).name), { status: 201 });
	} },
	{ method: "GET", path: "/ws/:id", policy: "view", handler({ request, env, account, params, role, url }) {
		if (request.headers.get("upgrade") !== "websocket") throw new HttpError(426, "expected a WebSocket upgrade");
		const origin = request.headers.get("origin"); // browsers always send it; any page may open a socket to us, so it must be our own
		if (origin && origin !== url.origin) throw new HttpError(403, "cross-site WebSocket");
		const viewer = url.searchParams.get("viewer") || crypto.randomUUID();
		const headers = new Headers(request.headers);
		if (account?.apiKey) throw new HttpError(403, "open a browser tab to connect as a Viewer");
		const identity = account ?? { id: `guest:${crypto.randomUUID()}`, name: "Guest" };
		headers.set("x-viewer", JSON.stringify({ viewer, account: identity.id, name: identity.name, author: identity.remoteId ?? identity.id, canEdit: allows(role, "edit") }));
		return documentOf(env, params.id).fetch(new Request(request, { headers }));
	} },
	{ method: "POST", path: "/api/documents/:id/transactions", policy: "edit", async handler({ request, env, account, params }) {
		const entry = await refused(documentOf(env, params.id).apply(await json(request), account.remoteId ?? account.id));
		return Response.json({ entry });
	} },
	{ method: "POST", path: "/api/documents/:id/undo", policy: "edit", async handler({ env, account, params }) {
		return Response.json({ entry: await refused(documentOf(env, params.id).undo(account.remoteId ?? account.id)) });
	} },
	{ method: "GET", path: "/api/documents/:id/outputs", policy: "signed-view", async handler({ env, account, params }) {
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
	{ method: "GET", path: "/api/documents/:id/components", policy: "view", async handler({ env, account, params, url }) {
		const results = account ? (await env.DB.prepare("select trusted from trust where account = ?").bind(account.id).all()).results : [];
		const trusted = new Set(results.map((row) => row.trusted));
		const position = historyPosition(url.searchParams.get("position"));
		const held = position === undefined ? await heldBy(env, params.id) : (await refused(documentOf(env, params.id).history(position))).document.components;
		const components = await Promise.all(Object.entries(held).map(async ([name, version]) => {
			const record = await readPinnedVersion(env, params.id, version).catch(() => null);
			const owner = record?.name.split("/")[0] ?? null;
			return { name, version, owner, manifest: record?.manifest ?? null, trusted: owner === "core" || owner === account?.name || trusted.has(owner) };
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
		const entry = await refused(documentOf(env, params.id).apply({ name: `${known ? "update" : "add"} ${name}`, operations: [operation] }, account.remoteId ?? account.id));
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
	{ method: "POST", path: "/api/trust", policy: "session", async handler({ request, env, account }) {
		const { account: trusted } = await json(request);
		if (typeof trusted !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(trusted) || trusted === "core") throw new HttpError(400, "trust names an Account");
		await env.DB.prepare("insert or ignore into trust values (?, ?, ?)").bind(account.id, trusted, new Date().toISOString()).run();
		return Response.json({ trusted });
	} },
	{ method: "DELETE", path: "/api/trust/:trusted", policy: "session", async handler({ env, account, params }) {
		await env.DB.prepare("delete from trust where account = ? and trusted = ?").bind(account.id, params.trusted).run();
		return Response.json({ trusted: null });
	} },
].map((route) => ({ ...route, pattern: new RegExp(`^${route.path.replace(/:(\w+)/g, "(?<$1>[^/]+)").replace(/\*(\w+)/, "(?<$1>.+)")}$`) }));

async function handle(request, env, route, match) {
	const url = new URL(request.url);
	if (["POST", "PATCH", "PUT"].includes(request.method)) {
		const expected = route.contentType ?? "application/json";
		const actual = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
		if (actual !== expected) throw new HttpError(415, `send ${expected}`);
	}
	if (request.method !== "GET" && request.headers.has("origin") && request.headers.get("origin") !== url.origin) throw new HttpError(403, "cross-site request");
	const context = { request, env, url, params: match.groups ?? {} };
	if (route.policy !== "public") {
		context.account = await authenticate(request, env);
		if (!context.account && (request.headers.has("authorization") || !["identity", "view"].includes(route.policy))) throw new HttpError(401, "sign in first");
		if (route.policy === "session" && context.account.apiKey) throw new HttpError(403, "an API key cannot manage your Account");
		if (!["account", "identity", "session"].includes(route.policy)) {
			context.role = await permission(env, context.account, context.params.id);
			if (!context.role || !allows(context.role, route.policy === "signed-view" ? "view" : route.policy)) throw new HttpError(context.role ? 403 : 404, "no such Document for you");
		}
	}
	return route.handler(context);
}

const pages = { "/documents": "/index.html", "/account": "/index.html", "/settings": "/index.html", "/sign-in": "/index.html", "/docs": "/index.html" };

export default {
	async fetch(request, env) {
		const url = new URL(request.url);
		const { pathname } = url;
		try {
			if (pathname.startsWith("/api/auth/")) return await authHandler(request, env);
			for (const route of routes) {
				const match = route.method === request.method && route.pattern.exec(pathname);
				if (!match) continue;
				if (["/api/bootstrap", "/api/library/:command", "/mcp"].includes(route.path) || route.path.startsWith("/versions/")) await ensureCore(env);
				return await handle(request, env, route, match);
			}
			if (/^\/(api|ws|sync|versions)\//.test(pathname)) throw new HttpError(404, "not found");
			if (pathname === "/" || /^\/d\/[^/]+$/.test(pathname)) url.pathname = "/index.html";
			else if (Object.hasOwn(pages, pathname)) url.pathname = pages[pathname];
			return env.ASSETS.fetch(new Request(url, request));
		} catch (error) {
			if (!(error instanceof HttpError)) throw error;
			const headers = { "cache-control": "no-store" };
			if (error.status === 401 && pathname === "/mcp") headers["www-authenticate"] = "Bearer";
			return Response.json({ error: error.message }, { status: error.status, headers });
		}
	},
};
