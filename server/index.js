// The Worker: static assets, the API, and the two Durable Object classes.
export { DocumentObject } from "./document-object.js";
export { LibraryObject } from "./library-object.js";

export default {
	async fetch(request, env) {
		const { pathname } = new URL(request.url);
		if (pathname === "/api/health") {
			const row = await env.DB.prepare("select count(*) as count from documents").first();
			return Response.json({ ok: true, documents: row.count, count: row.count });
		}
		if (pathname === "/") {
			const url = new URL(request.url);
			url.pathname = "/index.html";
			return env.ASSETS.fetch(new Request(url, request));
		}
		return env.ASSETS.fetch(request);
	},
};
