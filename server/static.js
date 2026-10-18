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
};

// roots: { urlPrefix: folder }, e.g. { app: "/repo/app" } serves /app/* from /repo/app.
export function createStatic(roots) {
	return async function serve(pathname, response) {
		const [, prefix, ...rest] = pathname.split("/").map(decodeURIComponent);
		if (!Object.hasOwn(roots, prefix)) return false;
		const root = roots[prefix];
		const file = resolve(root, ...rest);
		if (!file.startsWith(resolve(root) + sep)) return false;
		try {
			const body = await readFile(file);
			response.writeHead(200, {
				"content-type": TYPES[extname(file)] ?? "application/octet-stream",
				"cache-control": "no-store",
			});
			response.end(body);
			return true;
		} catch {
			return false;
		}
	};
}
