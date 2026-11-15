// The Worker: `wrangler dev` / Cloudflare entry. Static files (app/, core/, vendor/, components/) are
// served by the assets binding at the same URLs the Node server uses; this code routes the rest.
// Local mode: no authentication. Documents are known by a random id; the Board for one is at /d/<id>.
//
//   /  /api/documents...  /api/fonts  /fonts...  the Documents page, previews and fonts (documents-page.js)
//   GET  /new                                  creates a Document and redirects to its Board
//   GET  /d/<id>                               the Board
//   GET  /ws?document=<id>                     the Document's websocket (protocol: server/main.js)
//   POST /mcp                                  the MCP endpoint (agent tools over Document ids; worker/mcp.js)
//   POST /api/documents/<id>/reload-components asks every tab on the Document to reload components
//   GET  /api/components                       the component files, as the Node server lists them
//   GET  /api/component-versions, /api/versions/<id>, /modules/<version id>/components/<path>
//                                              Component versions, and their modules at URLs that never change (worker/component-versions.js)
//   GET  /api/library/<owner>/<name>/download  a component folder as a zip of its Draft's files (worker/library-object.js)
//   /fs/<path>                                alias for app/assets/<path>

import components from "./generated/components.json";
import { handleMcp } from "./mcp.js";
import { handleVersionRoute } from "./component-versions.js";
import { handleLibraryRoute } from "./library-object.js";

import { documentsPage, createDocument } from "./documents-page.js";

export { DocumentObject } from "./document-object.js";
export { DocumentIndex } from "./document-index.js";
export { LibraryObject } from "./library-object.js";

const ID = /^[0-9a-f]{32}$/;

export default {
	async fetch(request, env) {
		const url = new URL(request.url);
		const { pathname } = url;
		const document = (id) => env.DOCUMENT.get(env.DOCUMENT.idFromName(id));

		const page = await documentsPage(request, env);
		if (page) return page;
		if (pathname === "/") return asset(env, request, "/app/documents.html");
		if (pathname === "/new") return Response.redirect(new URL(`/d/${await createDocument(env)}`, url), 302);

		const reload = pathname.match(/^\/api\/documents\/([0-9a-f]{32})\/reload-components$/);
		if (reload && request.method === "POST") return document(reload[1]).fetch("http://document/reload-components", { method: "POST" });

		if (pathname === "/mcp") return handleMcp(request, env);

		if (pathname === "/ws") {
			const id = url.searchParams.get("document") ?? "";
			if (!ID.test(id)) return new Response("unknown Document", { status: 404 });
			return document(id).fetch(request);
		}
		if (ID.test(pathname.match(/^\/d\/([^/]+)$/)?.[1] ?? "")) return asset(env, request, "/app/index.html");
		if (pathname === "/api/components") return Response.json(components, { headers: { "cache-control": "no-store" } });

		const library = await handleLibraryRoute(request, env);
		if (library) return library;
		const version = await handleVersionRoute(request, env, (path) => asset(env, request, path));
		if (version) return version;
		if (pathname.startsWith("/fs/")) return asset(env, request, `/app/assets/${pathname.slice(4)}`);
		return new Response("not found", { status: 404 });
	},
};

// An asset fetched under another path, never cached by the browser (as the Node server does).
async function asset(env, request, path) {
	const response = await env.ASSETS.fetch(new Request(new URL(path, request.url), request));
	const headers = new Headers(response.headers);
	headers.set("cache-control", "no-store");
	return new Response(response.body, { status: response.status, headers });
}
