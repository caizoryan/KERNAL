// Puts the fixed font list (fonts/fonts.json and the files it names) into the FONTS R2 bucket, the
// way the Worker serves it: the files under their own names plus `manifest.json`.
//
//   node scripts/seed-fonts.js [persist-dir]   the local bucket under `wrangler dev --persist-to <dir>` (default .local-state)
//
// Deploying (ticket 08) will do the same against the real bucket.

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const TYPES = { ".ttf": "font/ttf", ".otf": "font/otf", ".woff": "font/woff", ".woff2": "font/woff2" };

// `bucket` is an R2 bucket binding; `dir` a URL to the fonts directory.
export async function seedFonts(bucket, dir) {
	const manifest = JSON.parse(await readFile(new URL("fonts.json", dir), "utf8"));
	for (const font of manifest) {
		const type = TYPES[font.file.slice(font.file.lastIndexOf("."))];
		await bucket.put(font.file, await readFile(new URL(font.file, dir)), { httpMetadata: { contentType: type } });
	}
	await bucket.put("manifest.json", JSON.stringify(manifest.map(({ family, file, weight, style }) => ({ family, file, weight, style }))));
	return manifest.length;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const { getPlatformProxy } = await import("wrangler");
	const proxy = await getPlatformProxy({ configPath: "wrangler.jsonc", persist: { path: `${process.argv[2] ?? ".local-state"}/v3` } });
	try {
		console.log(`seeded ${await seedFonts(proxy.env.FONTS, new URL("../fonts/", import.meta.url))} fonts`);
	} finally {
		await proxy.dispose();
	}
}
