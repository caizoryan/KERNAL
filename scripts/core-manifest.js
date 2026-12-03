// Builds server/core-bundle.json: every Core component (components/core/<name>/) as its text files plus the
// manifest read from importing its <name>.js module, so the Worker can publish Core without parsing code.
// Run by `npm start` and `npm run deploy` before wrangler; `node scripts/core-manifest.js [components dir]`.

import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import "./core-imports.js";
import { manifestOf } from "../engine/component-manifest.js";

const TEXT = /\.(js|svg|json|css|glsl|md|txt)$/;

async function textFiles(folder, prefix = "") {
	const files = {};
	for (const entry of await readdir(join(folder, prefix), { withFileTypes: true })) {
		const path = prefix ? `${prefix}/${entry.name}` : entry.name;
		if (entry.isDirectory()) Object.assign(files, await textFiles(folder, path));
		else if (TEXT.test(entry.name)) files[path] = await readFile(join(folder, path), "utf8");
	}
	return files;
}

// { "core/<name>": { files: { path: text }, manifest } } for each folder of `dir` that holds <name>/<name>.js.
export async function buildCoreBundle(dir) {
	const bundle = {};
	// (No components/core yet: an empty bundle.)
	const entries = await readdir(dir, { withFileTypes: true }).catch((error) => (error.code === "ENOENT" ? [] : Promise.reject(error)));
	for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
		if (!entry.isDirectory()) continue;
		const folder = join(dir, entry.name);
		const module = await import(pathToFileURL(join(folder, `${entry.name}.js`)).href);
		bundle[`core/${entry.name}`] = { files: await textFiles(folder), manifest: manifestOf(module) };
	}
	return bundle;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const bundle = await buildCoreBundle(process.argv[2] ?? fileURLToPath(new URL("../components/core", import.meta.url)));
	await writeFile(new URL("../server/core-bundle.json", import.meta.url), JSON.stringify(bundle));
	console.log(`core bundle: ${Object.keys(bundle).length} components`);
}
