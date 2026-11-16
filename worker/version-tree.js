// The version tree over HTTP (ADR 0019, ticket 18): adding a component from a Document to your
// Library, Duplicating one, the update offers a Document makes to an editor, and swapping. The
// decisions are the Library's (library/library.js); this file looks up who may do what (Access)
// and applies the result to the Document as one Transaction by the caller, so it undoes.
//
//   POST /api/library/add             { document, component }        add the component at the version the Document holds
//   POST /api/library/duplicate       { document, component, name }  a new component under your name from the held version
//   GET  /api/documents/<id>/component-offers                        [{ component, from, to, author, time }]; nothing for view
//   POST /api/documents/<id>/component-offers/not-now  { components } stop asking about them for this Document (needs edit)
//   GET  /api/documents/<id>/components/<owner>/<name>/versions      { held, descendants, siblings } (records)
//   POST /api/documents/<id>/components/<owner>/<name>  { version, mode: "update" | "swap" }  (needs edit)

import { accessToOrLocal } from "./sharing.js";
import { libraryFor } from "./library-object.js";

const text = (message, status) => new Response(message, { status, headers: { "content-type": "text/plain" } });
const ID = "([0-9a-f]{32})";

export async function versionTreeRoutes(request, env, account) {
	const { pathname } = new URL(request.url);
	const { method } = request;
	// Made on use: a Worker without the Library binding (a bare sync test) never reaches it.
	const library = new Proxy({}, { get: (_, command) => (...args) => libraryFor(env, account)[command](...args) });
	const document = (id) => env.DOCUMENT.get(env.DOCUMENT.idFromName(id));
	const body = () => request.json().catch(() => ({}));
	// The Document `id` as this caller may reach it, or a refusal.
	const reach = async (id, needs) => {
		const found = await accessToOrLocal(env, id, account);
		return found?.can[needs] ? found : null;
	};
	const failed = (error) => text(error.message, /no such|does not hold|unknown|not a version/.test(error.message) ? 404 : 400);

	if (pathname === "/api/library/add" || pathname === "/api/library/duplicate") {
		if (method !== "POST") return text("method not allowed", 405);
		const { document: id, component, name } = await body();
		if (typeof id !== "string" || !/^[0-9a-f]{32}$/.test(id) || !(await reach(id, "view"))) return text("no such Document", 404);
		try {
			const version = (await document(id).read()).components?.[component];
			if (version === undefined) throw new Error(`the Document does not hold ${component}`);
			return Response.json(pathname.endsWith("/add") ? await library.add(component, version) : await library.duplicate(`${component}@${version}`, name));
		} catch (error) {
			return failed(error);
		}
	}

	const match = pathname.match(new RegExp(`^/api/documents/${ID}/(component-offers(?:/not-now)?|components/([^/]+/[^/]+)(/versions)?)$`));
	if (!match) return null;
	const [, id, what, component, versions] = match;
	const editor = await reach(id, "edit");
	const viewer = editor ?? (await reach(id, "view"));
	if (!viewer) return text("no such Document", 404);

	try {
		if (what === "component-offers" && method === "GET") {
			return Response.json(await library.offers(await document(id).read(), { id, canEdit: Boolean(editor) }), { headers: { "cache-control": "no-store" } });
		}
		if (what === "component-offers/not-now" && method === "POST") {
			if (!editor) return text("you have view access, not edit", 403);
			const { components } = await body();
			if (!Array.isArray(components) || components.some((one) => typeof one !== "string")) return text("components must be a list of names", 400);
			await library.notNow(id, components);
			return Response.json({ ok: true });
		}
		if (component && versions && method === "GET") {
			const held = (await document(id).read()).components?.[component];
			if (held === undefined) throw new Error(`the Document does not hold ${component}`);
			return Response.json({ held, ...(await library.relatives(component, held)) }, { headers: { "cache-control": "no-store" } });
		}
		if (component && !versions && method === "POST") {
			if (!editor) return text("you have view access, not edit", 403);
			const { version, mode } = await body();
			if (mode !== "update" && mode !== "swap") return text('mode must be "update" or "swap"', 400);
			const operations = await library[mode](await document(id).read(), component, version);
			await document(id).apply({ name: `${mode} ${component}`, author: account.username, operations });
			return Response.json({ component, version, mode });
		}
	} catch (error) {
		return failed(error);
	}
	return text("method not allowed", 405);
}
