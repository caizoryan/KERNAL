// Component versions in the Worker (ADRs 0018, 0024): the version store over R2, Core published
// into it, and the routes browsers load components by.
//
//   GET /api/component-versions            { "core/add": { id, main }, ... }: the newest version of each Core component
//   GET /api/versions/<id>                 one version's record, with its `main` file
//   GET /versions/<id>/components/<path>   a file of that version, cached for good (it can never change);
//                                          its imports of the app's own files (/core, /app, helper folders)
//                                          rewritten to their one URL (shared-imports.js). Any other path
//                                          under /versions/<id>/ is the app's own file, not cached
//   GET /modules/<id>/...                  the same: the URLs before /versions/, still served
//
// Core's files come from worker/generated/core-files.json (scripts/component-manifest.js, run by
// wrangler at start and whenever components/ changes). The first request in a Worker after a start
// or deploy publishes them: a changed component becomes a new version of core/<name> whose parent is
// the previous one; an unchanged one makes none.

import coreFiles from "./generated/core-files.json";
import coreBundle from "./generated/core-bundle.json";
import { createVersionStore } from "../library/version-store.js";
import { createR2Blobs } from "./r2-blobs.js";
import { sharedImports } from "./shared-imports.js";

const stores = new WeakMap(); // R2 bucket → { store, published }

function state(env) {
	if (!stores.has(env.COMPONENT_FILES)) stores.set(env.COMPONENT_FILES, { store: createVersionStore({ blobs: createR2Blobs(env.COMPONENT_FILES) }), published: null });
	return stores.get(env.COMPONENT_FILES);
}

export const versionStore = (env) => state(env).store;

// The path of a version's main module: `<name>/<name>.js` for a folder, `<name>.js` for a single file.
export function mainFile(component, files) {
	const name = component.slice(component.lastIndexOf("/") + 1);
	return [`${name}/${name}.js`, `${name}.js`].find((path) => path in files);
}

// Publishes Core once per Worker start; resolves { latest: { "core/add": id }, offered: { "core/add": { id, main } } }.
// Only the finished result is shared between requests, never the promise: on Cloudflare a promise can
// settle only in the request that made it, so a shared one whose request ended first (a browser
// cancelling it on navigation) would hang every later request in the isolate. Requests that arrive
// before the first publish finishes each publish themselves; that is cheap and idempotent once
// heads/core matches (scripts/deploy-cloud.sh makes the first, expensive one right after deploying).
export async function coreVersions(env) {
	const held = state(env);
	if (held.published) return held.published;
	const latest = await held.store.publishCore(coreFiles, coreBundle);
	// Each newest Core version is the files in hand (that is what was just published or matched), so its
	// main file is found there: no read per component (a fresh isolate used to make one for each, seconds).
	const offered = {};
	for (const [component, id] of Object.entries(latest)) offered[component] = { id, main: mainFile(component, coreFiles[component.slice("core/".length)] ?? (await held.store.version(id)).files) };
	return (held.published = { latest, offered });
}

const TYPES = { js: "text/javascript; charset=utf-8", svg: "image/svg+xml", json: "application/json" };
const IMMUTABLE = "public, max-age=31536000, immutable";
// The helpers a version's modules import (/core, /app, ...) are the app's own files, the same whatever the
// version id in the URL, and they change only when the Worker is deployed. A deploy does not change the
// URL, so they are not immutable: a browser keeps one 5 minutes without asking, then asks with the
// assets' ETag (If-None-Match is passed on to them), which costs a 304 and no body. Not longer, so a
// deploy that changes a helper reaches a returning browser within minutes.
const HELPER = "public, max-age=300, must-revalidate";

// Answers the version routes, or null when the path is not one. `asset(path)` fetches the app's own file.
export async function handleVersionRoute(request, env, asset) {
	const { pathname } = new URL(request.url);
	if (request.method !== "GET") return null;

	if (pathname === "/api/component-versions") {
		return Response.json((await coreVersions(env)).offered, { headers: { "cache-control": "no-store" } });
	}
	const record = pathname.match(/^\/api\/versions\/([^/]+)$/);
	if (record) {
		await coreVersions(env);
		const version = await versionStore(env).version(record[1]);
		if (!version) return new Response("unknown version", { status: 404 });
		return Response.json({ ...version, main: mainFile(version.component, version.files) }, { headers: { "cache-control": IMMUTABLE } });
	}
	// /versions/ is what the Board asks for; /modules/ was, and stays served (a browser may hold its files for good).
	const module = pathname.match(/^\/(modules|versions)\/([0-9a-f]{64})(\/.*)$/);
	if (module) {
		const [, prefix, id, rest] = module;
		if (!rest.startsWith("/components/")) {
			// An app file: no version to look up (it is the same for every id), so no R2 read and no Core publish.
			const response = await asset(rest);
			if (response.status !== 200 && response.status !== 304) return response;
			const headers = new Headers(response.headers);
			headers.set("cache-control", HELPER);
			return new Response(response.body, { status: response.status, headers });
		}
		await coreVersions(env);
		const store = versionStore(env);
		const version = await store.version(id);
		if (!version) return new Response("unknown version", { status: 404 });
		const path = rest.slice("/components/".length);
		const extension = path.split(".").pop();
		let text = await store.file(id, path);
		// Its helpers imported from the app's one URL for each, shared by every version (shared-imports.js).
		if (text !== null && extension === "js") text = sharedImports(text, { base: `/${prefix}/${id}`, path, files: version.files });
		if (text !== null) return new Response(text, { headers: { "content-type": TYPES[extension] ?? "text/plain", "cache-control": IMMUTABLE } });
		return asset(rest);
	}
	return null;
}
