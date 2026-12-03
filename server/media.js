// R2 serves the fixed font catalog and PNG previews protected by Document Roles.
import { HttpError } from "./http.js";

const fonts = async (env) => (await (await env.FONTS.get("manifest.json"))?.json()) ?? [];
const png = [137, 80, 78, 71, 13, 10, 26, 10];
const maxPreview = 2_000_000;

export const mediaRoutes = [
	{ method: "GET", path: "/api/fonts", policy: "public", async handler({ env }) {
		return Response.json([...new Set((await fonts(env)).map(({ family }) => family))].sort());
	} },
	{ method: "GET", path: "/fonts.css", policy: "public", async handler({ env }) {
		const body = (await fonts(env)).map(({ family, file, weight, style }) => `@font-face { font-family: ${JSON.stringify(family)}; src: url("/fonts/${encodeURIComponent(file)}"); font-weight: ${weight}; font-style: ${style}; font-display: swap; }`).join("\n");
		return new Response(body, { headers: { "content-type": "text/css; charset=utf-8", "cache-control": "public, max-age=300" } });
	} },
	{ method: "GET", path: "/fonts/:file", policy: "public", async handler({ env, params }) {
		const file = decodeURIComponent(params.file);
		if (!(await fonts(env)).some((font) => font.file === file)) throw new HttpError(404, "no such font");
		const object = await env.FONTS.get(file);
		if (!object) throw new HttpError(404, "no such font");
		const headers = new Headers({ "cache-control": "public, max-age=86400", "x-content-type-options": "nosniff" });
		object.writeHttpMetadata(headers);
		return new Response(object.body, { headers });
	} },
	{ method: "GET", path: "/api/documents/:id/preview", policy: "view", async handler({ env, params }) {
		const object = await env.PREVIEWS.get(params.id);
		if (!object) throw new HttpError(404, "no preview");
		return new Response(object.body, { headers: { "content-type": "image/png", "cache-control": "private, no-store", etag: object.httpEtag } });
	} },
	{ method: "PUT", path: "/api/documents/:id/preview", policy: "edit", contentType: "image/png", async handler({ env, params, request }) {
		if (Number(request.headers.get("content-length")) > maxPreview) throw new HttpError(413, "preview is too large");
		const reader = request.body?.getReader();
		if (!reader) throw new HttpError(400, "a preview must be a PNG");
		const chunks = [];
		let size = 0;
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			size += value.length;
			if (size > maxPreview) {
				await reader.cancel();
				throw new HttpError(413, "preview is too large");
			}
			chunks.push(value);
		}
		const bytes = new Uint8Array(size);
		let offset = 0;
		for (const chunk of chunks) {
			bytes.set(chunk, offset);
			offset += chunk.length;
		}
		if (!png.every((byte, index) => bytes[index] === byte)) throw new HttpError(400, "a preview must be a PNG");
		await env.PREVIEWS.put(params.id, bytes, { httpMetadata: { contentType: "image/png" } });
		const previewedAt = new Date().toISOString();
		await env.DB.prepare("update documents set previewed_at = ? where id = ?").bind(previewedAt, params.id).run();
		return Response.json({ id: params.id, previewedAt });
	} },
];
