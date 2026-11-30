// What the Documents page needs from the Worker: the Document index (labels and dates), previews
// in R2 and the fixed font list in R2. Called from worker/index.js; returns null for a request that
// is not one of these.
//
//   POST  /api/documents               { name? } creates a Document: 201 { id }. Cloud: { id, name? } registers a Document a
//                                      Local server made offline (409 if the id is taken); its content then arrives by /sync
//   GET   /api/documents               the ids
//   GET   /api/documents/details       [{ id, name, created, updated }] (ISO dates), oldest first
//   PATCH /api/documents/<id>          { name } changes the label (any text; labels may repeat)
//   GET   /api/documents/previews      { "<id>": time } for the Documents the caller can see (owned, and shared with them) that
//                                      have a preview: the time it was made (ms since epoch), by head, no bodies
//   GET   /api/documents/<id>/preview  the preview PNG (404 if none), its time in x-preview-time;  POST a PNG body replaces it
//                                      (x-preview-time, a number of ms, says when it was made: for copying a preview between
//                                      servers, ADR 0022; default now). The time is kept in the object's customMetadata
//   GET   /api/fonts                   the families of the fixed list, sorted
//   GET   /fonts.css                   an @font-face per listed font, loading from /fonts/<file>
//   GET   /fonts/<file>                a listed font file, from R2

import { documentStore } from "./document-store.js";
import { validBranchParent, visibleBranchRows } from "./branch-metadata.js";
import { accessTo, listShared } from "./sharing.js";
import { isCloud } from "./identity.js";

const ID = /^[0-9a-f]{32}$/;
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const MAX_NAME = 200;
const MAX_PREVIEW = 10 * 1024 * 1024;

// When a preview was made: its kept time, else (saved before times were kept) when it was uploaded.
export const previewTime = (object) => {
	const kept = Number(object.customMetadata?.time);
	return Number.isFinite(kept) && kept > 0 ? kept : object.uploaded.getTime();
};

export const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
const text = (message, status) => new Response(message, { status, headers: { "content-type": "text/plain" } });

// A label as typed: trimmed, never empty, not absurdly long. Returns null when it is not text.
export function label(value) {
	if (typeof value !== "string") return null;
	return value.trim().slice(0, MAX_NAME) || null;
}

async function body(request) {
	try {
		return await request.json();
	} catch {
		return {};
	}
}

// Creates a Document owned by `account`: its room, and its row in the store.
export async function createDocument(env, account, name = "Untitled") {
	const id = newId();
	await env.DOCUMENT.get(env.DOCUMENT.idFromName(id)).fetch(`http://document/create?document=${id}`);
	await documentStore(env).create(id, account.id, name);
	return id;
}

// `account` is who is asking; the routes answer 404 for a Document that is not theirs, as for one that does not exist.
export async function documentsPage(request, env, account) {
	const { pathname } = new URL(request.url);
	const { method } = request;
	const store = documentStore(env);

	if (pathname === "/api/documents" && method === "POST") {
		const sent = (await body(request)) ?? {};
		const given = sent.name;
		// A Local server registers a Document it made offline under its own id (ADR 0022). Only the row: the content arrives by sync.
		if (sent.id !== undefined) {
			if (!isCloud(env) || typeof sent.id !== "string" || !ID.test(sent.id)) return text("a Document id is 32 hex characters, in the cloud", 400);
			const { branchedFrom } = sent;
			if (branchedFrom !== undefined && (!account.apiKey || !validBranchParent(branchedFrom, sent.id))) return text("invalid Branch metadata for account sync", 400);
			const branch = branchedFrom ? { branchedFrom: { document: branchedFrom.document, heads: branchedFrom.heads } } : undefined;
			if (!(await store.register(sent.id, account.id, label(given) ?? "Untitled", branch))) return text("that id is taken", 409);
			return Response.json({ id: sent.id }, { status: 201 });
		}
		return Response.json({ id: await createDocument(env, account, label(given) ?? "Untitled") }, { status: 201 });
	}
	if (pathname === "/api/documents" && method === "GET") return Response.json((await store.list(account.id)).map((entry) => entry.id));
	if (pathname === "/api/documents/details" && method === "GET") {
		const rows = await store.list(account.id);
		const alsoVisible = !isCloud(env) && rows.some(({ branchedFrom }) => branchedFrom) ? await listShared(env, account) : [];
		return Response.json(await visibleBranchRows(store, rows, account, alsoVisible), { headers: { "cache-control": "no-store" } });
	}
	if (pathname === "/api/documents/previews" && method === "GET") {
		const visible = new Set((await store.list(account.id)).map((entry) => entry.id));
		if (isCloud(env)) for (const { id } of await listShared(env, account)) visible.add(id);
		// All at once: one after another, each a round trip to R2, this took seconds for a few dozen Documents.
		const heads = await Promise.all([...visible].map(async (id) => [id, await env.PREVIEWS.head(id)]));
		const times = Object.fromEntries(heads.filter(([, head]) => head).map(([id, head]) => [id, previewTime(head)]));
		return Response.json(times, { headers: { "cache-control": "no-store" } });
	}

	const one = pathname.match(/^\/api\/documents\/([0-9a-f]{32})(\/preview)?$/);
	if (one && ID.test(one[1])) {
		const [, id, preview] = one;
		const mine = await accessTo(env, id, account);
		if (!mine) return text("no such Document", 404);
		if (!preview && method === "PATCH") {
			if (!mine.owner) return text("only the Owner renames a Document", 403);
			const name = label((await body(request)).name);
			if (!name) return text("a Document needs a name", 400);
			return (await store.rename(id, name)) ? Response.json({ id, name }) : text("no such Document", 404);
		}
		if (preview && method === "POST") {
			if (!mine.can.edit) return text("view only", 403);
			const bytes = new Uint8Array(await request.arrayBuffer());
			if (bytes.length > MAX_PREVIEW) return text("preview too large", 413);
			if (!PNG_MAGIC.every((byte, at) => bytes[at] === byte)) return text("a preview must be a PNG", 400);
			const given = request.headers.get("x-preview-time");
			const time = given === null ? Date.now() : Number(given);
			if (!Number.isFinite(time) || time <= 0) return text("x-preview-time is a number of milliseconds", 400);
			await env.PREVIEWS.put(id, bytes, { httpMetadata: { contentType: "image/png" }, customMetadata: { time: String(Math.round(time)) } });
			return new Response(null, { status: 204 });
		}
		if (preview && method === "GET") {
			const object = await env.PREVIEWS.get(id);
			if (!object) return text("no preview", 404);
			// Asked for with ?v=<its time> (the Documents page, from /api/documents/previews), the picture at that URL
			// is the picture of that time: a browser keeps it, privately (it is behind sign-in), and never asks again.
			// Without, it may have changed: the browser asks each time, and gets a 304 while the ETag matches.
			const headers = { "content-type": "image/png", "x-preview-time": String(previewTime(object)), etag: object.httpEtag };
			if (new URL(request.url).searchParams.has("v")) headers["cache-control"] = "private, max-age=31536000, immutable";
			else {
				headers["cache-control"] = "private, no-cache";
				if (request.headers.get("if-none-match") === object.httpEtag) return new Response(null, { status: 304, headers });
			}
			return new Response(object.body, { headers });
		}
	}

	return null;
}

// The fixed font list, for everyone (the sign-in page uses it too); null for any other request.
export async function fontsPage(request, env) {
	const { pathname } = new URL(request.url);
	const { method } = request;
	if (pathname === "/api/fonts" && method === "GET") {
		const families = new Set((await fontList(env)).map((font) => font.family));
		return Response.json([...families].sort((a, b) => a.localeCompare(b)));
	}
	if (pathname === "/fonts.css" && method === "GET") {
		const css = (await fontList(env))
			.map((font) => `@font-face { font-family: "${font.family}"; src: url("/fonts/${encodeURIComponent(font.file)}"); font-weight: ${font.weight}; font-style: ${font.style}; font-display: swap; }`)
			.join("\n");
		return new Response(css, { headers: { "content-type": "text/css", "cache-control": "public, max-age=3600" } });
	}
	const file = pathname.match(/^\/fonts\/([^/]+)$/);
	if (file && method === "GET") {
		const name = decodeURIComponent(file[1]);
		if (!(await fontList(env)).some((font) => font.file === name)) return text("not found", 404);
		const object = await env.FONTS.get(name);
		if (!object) return text("not found", 404);
		return new Response(object.body, { headers: { "content-type": object.httpMetadata?.contentType ?? "application/octet-stream", "cache-control": FONT_FILE } });
	}
	return null;
}

// A font file is named by what it is (scripts/seed-fonts.js); a day, then asked about again.
const FONT_FILE = "public, max-age=86400";
// The seeded list (scripts/seed-fonts.js); empty until seeded. Read once in a while per isolate, not
// per request: it changes only when the fonts are seeded, which shows within MANIFEST_MEMORY.
const MANIFEST_MEMORY = 10 * 60_000;
const manifests = new WeakMap(); // R2 bucket → { at, list }
async function fontList(env) {
	const held = manifests.get(env.FONTS);
	if (held && Date.now() - held.at < MANIFEST_MEMORY) return held.list;
	const object = await env.FONTS.get("manifest.json");
	const list = object ? await object.json() : [];
	if (list.length) manifests.set(env.FONTS, { at: Date.now(), list });
	return list;
}
