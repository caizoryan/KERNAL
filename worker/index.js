// The Worker: `wrangler dev` / Cloudflare entry. Static files (app/, core/, vendor/, components/) are
// served by the assets binding at the URLs the browser uses; this code routes the rest.
// Documents are known by a random id; the Board for one is at /d/<id>.
//
// Local mode (MODE unset or "local"): no authentication; every caller is the one configured Account.
// Cloud mode (MODE "cloud"): Better Auth sign-in; a Document is reachable only by the Account that owns it.
//
//   /sign-in  /api/auth/*  /api/auth-methods   sign in (Better Auth, worker/auth.js); the page is app/sign-in.html
//   GET  /api/account                          the caller: { id, username, email?, mode } (401 signed out)
//   POST /api/account/username                 { username } chosen once, at sign-up (worker/auth.js)
//   GET  /settings                             account settings: the Accounts whose code you run (app/settings.html)
//   /api/trust...                              Trust: who the caller has agreed to run code from (worker/trust.js)
//   GET/PUT/DELETE /api/radial-menu            the Account's Radial menu arrangement; sessions and API keys, both modes (worker/radial-menu.js)
//   /  /api/documents...                       the Documents page and previews (documents-page.js)
//   /api/fonts  /fonts.css  /fonts...          the fixed font list (public)
//   GET  /api/documents/shared, /api/documents/<id>/people...  sharing with Roles (sharing.js)
//   GET  /api/keys, POST /api/keys, DELETE /api/keys/<id>   API keys (cloud; signed in only; worker/api-keys.js)
//   GET  /account                             the account settings page: API keys (cloud; app/account.html)
//   DELETE /api/documents/<id>, GET /api/documents/trash, POST /api/documents/<id>/restore, POST /api/documents/<id>/hand-over  (trash.js)
//   GET  /api/sync, POST /api/sync, POST /api/sync/notices/<id>/dismiss   a Local server's sync with the cloud (Local; account-sync.js)
//   GET  /new                                 creates a Document and redirects to its Board
//   GET  /d/<id>                               the Board
//   GET  /ws?document=<id>                     the Document's websocket (protocol: worker/document-object.js)
//   GET  /sync?document=<id>                   the Document's sync websocket for a peer Worker (worker/document-object.js)
//   POST /mcp                                 the MCP endpoint (agent tools over Document ids; worker/mcp.js)
//   POST /api/documents/<id>/reload-components asks every tab on the Document to reload components
//   GET  /api/components                       the component files (listed by the build)
//   GET  /api/component-versions, /api/versions/<id>, /modules/<version id>/components/<path>
//                                              Component versions, and their modules at URLs that never change (worker/component-versions.js)
//   GET  /api/library/<owner>/<name>/download  a component folder as a zip of its Draft's files (worker/library-object.js)
//   GET/POST /api/library/state, GET /api/library/versions/<id>, POST /api/library/versions
//                                              a Local server syncing its Library with this one (worker/library-object.js)
//   /fs/<path>                                 alias for app/assets/<path>
//   /api/dev/last-link?email=                  cloud with DEV_EMAIL=1 only: the sign-in link that would have been emailed
//
// Every request to a Document or the Documents page is authenticated here; Document Durable Objects
// are reached only through this Worker and trust the account headers it sets.

import components from "./generated/components.json";
import docs from "./generated/docs.json";
import { docsRoute } from "./docs.js";
import { handleVersionRoute } from "./component-versions.js";
import { handleLibraryRoute } from "./library-object.js";
import { handleTrust } from "./trust.js";
import { mergeHistoryRoute } from "./merge-history.js";
import { handleRadialMenu } from "./radial-menu.js";
import { namedVersionRoutes } from "./named-versions.js";
import { versionTreeRoutes } from "./version-tree.js";

import { documentsPage, fontsPage, createDocument } from "./documents-page.js";
import { accessTo, accessToOrLocal, accessSummary, sharingRoutes } from "./sharing.js";
import { trashRoutes, purgeExpired } from "./trash.js";
import { branchRoutes } from "./branches.js";
import { identify, isCloud } from "./identity.js";
import { createAuth, chooseUsername, signInMethods } from "./auth.js";
import { devLastLink } from "./email.js";
import { keyRoutes } from "./api-keys.js";
import { syncOf, syncRoutes } from "./account-sync.js";

export { DocumentObject } from "./document-object.js";
export { DocumentIndex } from "./document-index.js";
export { LibraryObject } from "./library-object.js";
export { AccountSync } from "./account-sync.js";

const ID = /^[0-9a-f]{32}$/;
// What needs a caller: the Documents page and Documents, their websocket, the agent endpoint, the account.
const NEEDS_ACCOUNT = /^(\/(new|account)?|\/d\/[^/]+|\/ws|\/mcp|\/api\/library\/(add|duplicate|state|versions(\/[0-9a-f]{64})?)|\/api\/library\/[^/]+\/[^/]+\/download|\/api\/documents(\/.*)?|\/api\/keys(\/.*)?|\/api\/account(\/username)?|\/settings|\/api\/trust(\/[^/]+)?|\/api\/radial-menu)$/;
const PAGES = /^(\/(new|account)?|\/d\/[^/]+|\/settings)$/;

export default {
	async fetch(request, env, ctx) {
		const url = new URL(request.url);
		const { pathname } = url;
		const document = (id) => env.DOCUMENT.get(env.DOCUMENT.idFromName(id));

		const manual = docsRoute(request, docs);
		if (manual) return manual;

		if (pathname.startsWith("/api/auth/")) return isCloud(env) ? createAuth(env, request).handler(request) : new Response("not found", { status: 404 });
		if (pathname === "/api/auth-methods") return Response.json(isCloud(env) ? signInMethods(env) : { local: true });
		if (pathname === "/api/dev/last-link") return (isCloud(env) && devLastLink(env, request)) || new Response("not found", { status: 404 });
		if (pathname === "/sign-in") return isCloud(env) ? asset(env, request, "/app/sign-in.html") : Response.redirect(new URL("/", url), 302);

		// A peer's sync socket for a Document. Local mode: a Local Worker's peer (no key to check). Cloud: a Local server
		// syncing its Account, with `Authorization: Bearer lpk_...`; it syncs what its Account may see, and edits at its Role.
		if (pathname === "/sync") {
			const id = url.searchParams.get("document") ?? "";
			if (!ID.test(id)) return new Response("unknown Document", { status: 404 });
			if (!isCloud(env)) return document(id).fetch(request);
			const { account, badKey } = await identify(request, env);
			if (badKey || !account?.apiKey) return new Response("sync needs an API key: Authorization: Bearer lpk_...", { status: 401 });
			const mine = await accessTo(env, id, account);
			if (!mine) return new Response("unknown Document", { status: 404 });
			const headers = new Headers(request.headers);
			for (const name of ["x-account-username", "x-account-id", "x-role"]) headers.delete(name);
			headers.set("x-account-id", account.id);
			headers.set("x-role", mine.can.edit ? "edit" : "view");
			return document(id).fetch(new Request(request, { headers }));
		}

		// A Local server with a cloud to sync with: the sync loop is started by use, and /api/sync reports on it.
		if (!isCloud(env)) {
			if (/^\/(d\/.*|api\/.*|ws|mcp)?$/.test(pathname)) ctx?.waitUntil(syncOf(env)?.start());
			const synced = await syncRoutes(request, env);
			if (synced) return synced;
		}

		const fonts = await fontsPage(request, env);
		if (fonts) return fonts;

		if (NEEDS_ACCOUNT.test(pathname)) {
			const { user, account, badKey } = await identify(request, env);
			if (badKey) return new Response("unknown or revoked API key", { status: 401 });
			if (pathname === "/api/account") return accountResponse(env, user, account);
			if (pathname === "/api/account/username") {
				if (request.method !== "POST") return new Response("method not allowed", { status: 405 });
				if (!user || !isCloud(env)) return new Response("sign in first", { status: 401 });
				const { username } = await request.json().catch(() => ({}));
				const chosen = await chooseUsername(env, user, username);
				return chosen.status === 200 ? Response.json({ username }) : new Response(chosen.message, { status: chosen.status });
			}
			// A Document is as if it did not exist for someone who may not view it (Access, worker/access.js).
			// Someone signed out may still view through a link: the Board, its websocket and its access summary.
			const openSocket = async () => {
				const id = url.searchParams.get("document") ?? "";
				// A Document shared with the Account and not yet here is fetched from the cloud when first opened (Local).
				if (!isCloud(env) && ID.test(id)) await syncOf(env)?.open(id);
				const mine = ID.test(id) ? await accessToOrLocal(env, id, account) : null;
				if (!mine) return new Response("unknown Document", { status: 404 });
				// The room is told who this is and what they may do; whatever the client sent as that is dropped.
				const headers = new Headers(request.headers);
				for (const name of ["x-account-username", "x-account-id", "x-role", "x-owner", "x-link"]) headers.delete(name);
				if (isCloud(env)) {
					if (account) headers.set("x-account-username", account.username), headers.set("x-account-id", account.id);
					headers.set("x-owner", mine.owner ? "1" : "0");
					headers.set("x-role", (!mine.owner && mine.role) || "");
					headers.set("x-link", mine.link);
				}
				return document(id).fetch(new Request(request, { headers }));
			};
			const summary = pathname.match(/^\/api\/documents\/([0-9a-f]{32})\/access$/);
			if (!account) {
				if (request.method === "GET") {
					const namedVersions = await namedVersionRoutes(request, env, null);
					if (namedVersions) return namedVersions;
				}
				const branches = await branchRoutes(request, env, null);
				if (branches) return branches;
				const board = pathname.match(/^\/d\/([^/]+)$/)?.[1];
				const named = summary?.[1] ?? board ?? (pathname === "/ws" ? url.searchParams.get("document") : null);
				const mine = isCloud(env) && ID.test(named ?? "") ? await accessToOrLocal(env, named, null) : null;
				if (!mine) return refuse(request, user);
				if (pathname === "/ws") return openSocket();
				return summary ? Response.json(accessSummary(mine, null), { headers: { "cache-control": "no-store" } }) : asset(env, request, "/app/index.html");
			}

			if (summary) {
				const mine = await accessToOrLocal(env, summary[1], account);
				return mine ? Response.json(accessSummary(mine, account), { headers: { "cache-control": "no-store" } }) : new Response("no such Document", { status: 404 });
			}

			// Agents (API keys) never manage keys, and /mcp takes only a key in the cloud.
			if (pathname === "/mcp" && isCloud(env) && !account.apiKey) return new Response("the MCP endpoint needs an API key: Authorization: Bearer lpk_...", { status: 401 });
			const keys = await keyRoutes(request, env, account);
			if (keys) return keys;
			const opens = async (id) => Boolean(await accessToOrLocal(env, id, account));

			const shared = await sharingRoutes(request, env, account);
			if (shared) return shared;
			const branches = await branchRoutes(request, env, account);
			if (branches) return branches;
			const trashed = await trashRoutes(request, env, account);
			if (trashed) return trashed;
			const trust = await handleTrust(request, env, account);
			if (trust) return trust;
			const historyMerge = await mergeHistoryRoute(request, env, account);
			if (historyMerge) return historyMerge;
			const radialMenu = await handleRadialMenu(request, env, account);
			if (radialMenu) return radialMenu;
			const namedVersions = await namedVersionRoutes(request, env, account);
			if (namedVersions) return namedVersions;
			if (pathname === "/settings") return asset(env, request, "/app/settings.html");

			const page = await documentsPage(request, env, account);
			if (page) return page;
			if (pathname === "/") return asset(env, request, "/app/documents.html");
			if (pathname === "/account") return isCloud(env) ? asset(env, request, "/app/account.html") : Response.redirect(new URL("/", url), 302);
			if (pathname === "/new") return Response.redirect(new URL(`/d/${await createDocument(env, account)}`, url), 302);
			// Loaded on first use: the MCP SDK and Better Auth both bundle zod, and bundled together at the
			// top level its initialisation runs too late for the SDK's schemas.
			if (pathname === "/mcp") return (await import("./mcp.js")).handleMcp(request, env, account);

			const library = await handleLibraryRoute(request, env, account);
			if (library) return library;

			const tree = await versionTreeRoutes(request, env, account);
			if (tree) return tree;

			const restoreHistory = pathname.match(/^\/api\/documents\/([0-9a-f]{32})\/restore-history$/);
			if (restoreHistory) {
				if (request.method !== "POST") return new Response("method not allowed", { status: 405 });
				const id = restoreHistory[1];
				const mine = await accessToOrLocal(env, id, account);
				if (!mine) return new Response("no such Document", { status: 404 });
				if (!mine.can.edit) return new Response("this Document is read-only", { status: 403 });
				return document(id).fetch(`http://document/restore-history?document=${id}`, {
					method: "POST", headers: { "x-account-username": account.username }, body: request.body,
				});
			}

			const reload = pathname.match(/^\/api\/documents\/([0-9a-f]{32})\/reload-components$/);
			if (reload && request.method === "POST") return (await accessToOrLocal(env, reload[1], account))?.can.edit ? document(reload[1]).fetch("http://document/reload-components", { method: "POST" }) : new Response("no such Document", { status: 404 });

			if (pathname === "/ws") return openSocket();
			const board = pathname.match(/^\/d\/([^/]+)$/)?.[1] ?? "";
			if (ID.test(board)) return (await opens(board)) ? asset(env, request, "/app/index.html") : new Response("unknown Document", { status: 404 });
		}

		if (pathname === "/api/components") return Response.json(components, { headers: { "cache-control": "no-store" } });

		const version = await handleVersionRoute(request, env, (path) => asset(env, request, path));
		if (version) return version;
		if (pathname.startsWith("/fs/")) return asset(env, request, `/app/assets/${pathname.slice(4)}`);
		return new Response("not found", { status: 404 });
	},
	// Nightly (wrangler.jsonc triggers): what has been in the trash for 30 days goes for good.
	async scheduled(_event, env) {
		await purgeExpired(env);
	},
};

function accountResponse(env, user, account) {
	if (!isCloud(env)) return Response.json({ ...account, mode: "local" });
	if (account?.apiKey) return Response.json({ id: account.id, username: account.username, mode: "cloud", apiKey: true });
	if (!user) return new Response("sign in first", { status: 401 });
	return Response.json({ id: user.id, email: user.email, username: account?.username ?? null, mode: "cloud" });
}

// A caller with no Account: signed out, or signed in and yet to choose a username. A page sends them
// to sign in (which asks for the username); anything else is refused.
function refuse(request, user) {
	const { pathname, search } = new URL(request.url);
	if (request.method === "GET" && PAGES.test(pathname) && request.headers.get("upgrade") !== "websocket") {
		return Response.redirect(new URL(`/sign-in?next=${encodeURIComponent(pathname + search)}`, request.url), 302);
	}
	return user ? new Response("choose a username first", { status: 403 }) : new Response("sign in first", { status: 401 });
}

// An asset fetched under another path, never cached by the browser.
async function asset(env, request, path) {
	const response = await env.ASSETS.fetch(new Request(new URL(path, request.url), request));
	const headers = new Headers(response.headers);
	headers.set("cache-control", "no-store");
	return new Response(response.body, { status: response.status, headers });
}
