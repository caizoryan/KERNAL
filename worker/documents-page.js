// What the Documents page needs from the Worker: the Document index (labels and dates), previews
// in R2 and the fixed font list in R2. Called from worker/index.js; returns null for a request that
// is not one of these.
//
//   POST  /api/documents               { name? } creates a Document: 201 { id }
//   GET   /api/documents               the ids
//   GET   /api/documents/details       [{ id, name, created, updated }] (ISO dates), oldest first
//   PATCH /api/documents/<id>          { name } changes the label (any text; labels may repeat)
//   GET   /api/documents/<id>/preview  the preview PNG (404 if none);  POST a PNG body replaces it
//   GET   /api/fonts                   the families of the fixed list, sorted
//   GET   /fonts.css                   an @font-face per listed font, loading from /fonts/<file>
//   GET   /fonts/<file>                a listed font file, from R2

const ID = /^[0-9a-f]{32}$/;
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const MAX_NAME = 200;
const MAX_PREVIEW = 10 * 1024 * 1024;

const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
const index = (env) => env.INDEX.get(env.INDEX.idFromName("documents"));
const text = (message, status) => new Response(message, { status, headers: { "content-type": "text/plain" } });

// A label as typed: trimmed, never empty, not absurdly long. Returns null when it is not text.
function label(value) {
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

// Creates a Document: its room, and its row in the index.
export async function createDocument(env, name = "Untitled") {
	const id = newId();
	await env.DOCUMENT.get(env.DOCUMENT.idFromName(id)).fetch(`http://document/create?document=${id}`);
	await index(env).create(id, name);
	return id;
}

export async function documentsPage(request, env) {
	const { pathname } = new URL(request.url);
	const { method } = request;

	if (pathname === "/api/documents" && method === "POST") {
		const given = (await body(request)).name;
		return Response.json({ id: await createDocument(env, label(given) ?? "Untitled") }, { status: 201 });
	}
	if (pathname === "/api/documents" && method === "GET") return Response.json((await index(env).list()).map((entry) => entry.id));
	if (pathname === "/api/documents/details" && method === "GET") return Response.json(await index(env).list(), { headers: { "cache-control": "no-store" } });

	const one = pathname.match(/^\/api\/documents\/([0-9a-f]{32})(\/preview)?$/);
	if (one && ID.test(one[1])) {
		const [, id, preview] = one;
		if (!preview && method === "PATCH") {
			const name = label((await body(request)).name);
			if (!name) return text("a Document needs a name", 400);
			return (await index(env).rename(id, name)) ? Response.json({ id, name }) : text("no such Document", 404);
		}
		if (preview && method === "POST") {
			if (!(await index(env).has(id))) return text("no such Document", 404);
			const bytes = new Uint8Array(await request.arrayBuffer());
			if (bytes.length > MAX_PREVIEW) return text("preview too large", 413);
			if (!PNG_MAGIC.every((byte, at) => bytes[at] === byte)) return text("a preview must be a PNG", 400);
			await env.PREVIEWS.put(id, bytes, { httpMetadata: { contentType: "image/png" } });
			return new Response(null, { status: 204 });
		}
		if (preview && method === "GET") {
			const object = await env.PREVIEWS.get(id);
			if (!object) return text("no preview", 404);
			return new Response(object.body, { headers: { "content-type": "image/png", "cache-control": "no-cache" } });
		}
	}

	if (pathname === "/api/fonts" && method === "GET") {
		const families = new Set((await fontList(env)).map((font) => font.family));
		return Response.json([...families].sort((a, b) => a.localeCompare(b)));
	}
	if (pathname === "/fonts.css" && method === "GET") {
		const css = (await fontList(env))
			.map((font) => `@font-face { font-family: "${font.family}"; src: url("/fonts/${encodeURIComponent(font.file)}"); font-weight: ${font.weight}; font-style: ${font.style}; font-display: swap; }`)
			.join("\n");
		return new Response(css, { headers: { "content-type": "text/css", "cache-control": "no-cache" } });
	}
	const file = pathname.match(/^\/fonts\/([^/]+)$/);
	if (file && method === "GET") {
		const name = decodeURIComponent(file[1]);
		if (!(await fontList(env)).some((font) => font.file === name)) return text("not found", 404);
		const object = await env.FONTS.get(name);
		if (!object) return text("not found", 404);
		return new Response(object.body, { headers: { "content-type": object.httpMetadata?.contentType ?? "application/octet-stream", "cache-control": "public, max-age=3600" } });
	}
	return null;
}

// The seeded list (scripts/seed-fonts.js); empty until seeded.
async function fontList(env) {
	const object = await env.FONTS.get("manifest.json");
	return object ? await object.json() : [];
}
