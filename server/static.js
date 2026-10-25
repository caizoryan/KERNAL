// Serves files from a fixed set of folders only. Nothing outside them is reachable.

import { readFile } from "node:fs/promises";
import { resolve, sep, extname } from "node:path";

const TYPES = {
	".html": "text/html; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".otf": "font/otf",
	".woff2": "font/woff2",
	".png": "image/png",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".svg": "image/svg+xml",
	".mp4": "video/mp4",
	".webm": "video/webm",
	".mov": "video/quicktime",
};

// roots: { urlPrefix: folder }, e.g. { app: "/repo/app" } serves /app/* from /repo/app.
// A `range` header (bytes=start-end) gets that part of the file: browsers need it to seek in a video.
export function createStatic(roots) {
	return async function serve(pathname, response, range) {
		const [, prefix, ...rest] = pathname.split("/").map(decodeURIComponent);
		if (!Object.hasOwn(roots, prefix)) return false;
		const root = roots[prefix];
		const file = resolve(root, ...rest);
		if (!file.startsWith(resolve(root) + sep)) return false;
		try {
			const body = await readFile(file);
			const headers = { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-store", "accept-ranges": "bytes" };
			const [, from, to] = /^bytes=(\d*)-(\d*)$/.exec(range ?? "") ?? [];
			if (from !== undefined && (from || to)) {
				const start = from ? Number(from) : Math.max(0, body.length - Number(to));
				const end = from && to ? Math.min(Number(to), body.length - 1) : body.length - 1;
				if (start > end) {
					response.writeHead(416, { "content-range": `bytes */${body.length}` });
					response.end();
					return true;
				}
				response.writeHead(206, { ...headers, "content-range": `bytes ${start}-${end}/${body.length}` });
				response.end(body.subarray(start, end + 1));
				return true;
			}
			response.writeHead(200, headers);
			response.end(body);
			return true;
		} catch {
			return false;
		}
	};
}
