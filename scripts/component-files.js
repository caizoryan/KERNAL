// Reads the repo's components from disk, for the build (scripts/component-manifest.js): the Worker
// cannot list directories or import browser modules, so what it needs is read here and written out.
//
// Components live under components/ as a flat `<id>.js`, or a folder `<id>/` holding `<id>.js`
// beside that component's Display and helpers. Folders without a matching `<id>.js` (shared
// helpers) are not components.
import { readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// Paths relative to the folder, sorted.
export async function componentFiles(dir) {
	const entries = await readdir(dir, { withFileTypes: true });
	const files = [];
	for (const entry of entries) {
		if (entry.isFile() && entry.name.endsWith(".js")) files.push(entry.name);
		else if (entry.isDirectory() && (await readdir(`${dir}/${entry.name}`)).includes(`${entry.name}.js`)) files.push(`${entry.name}/${entry.name}.js`);
	}
	return files.sort();
}

// The component id by convention: the file's name without folders or extension.
export const componentName = (file) => file.replace(/^.*\//, "").replace(/\.js$/, "");

// Core (ADR 0024): `{ name: { path: text } }`, one entry per component, each holding the files of
// its folder (paths relative to components/, as the modules import each other: "add/add.js") or
// its single file ("clamp.js").
export async function readCoreFiles(dir) {
	const core = {};
	for (const file of await componentFiles(dir)) {
		const folder = file.includes("/") ? file.slice(0, file.indexOf("/")) : null;
		const paths = folder ? (await readdir(`${dir}/${folder}`, { withFileTypes: true })).filter((entry) => entry.isFile()).map((entry) => `${folder}/${entry.name}`).sort() : [file];
		core[componentName(file)] = Object.fromEntries(await Promise.all(paths.map(async (path) => [path, await readFile(`${dir}/${path}`, "utf8")])));
	}
	return core;
}

// Imports every component file. A file that fails to load is reported in `failures` by its file
// name, as the browser does.
export async function readComponents(dir) {
	const files = await componentFiles(dir);
	const components = [];
	const failures = {};
	for (const file of files) {
		const path = join(dir, file);
		try {
			const url = `${pathToFileURL(path)}?v=${(await stat(path)).mtimeMs}`;
			const { id, schema = {}, inputs = {}, outputs = {}, container } = await import(url);
			// `container`: the input dropped nodes are wired into (ADR 0032), which the agent's Container edits need.
			components.push({ id, schema, inputs, outputs, ...(container ? { container } : {}) });
		} catch (error) {
			failures[componentName(file)] = `${file} failed to load: ${error.message}`;
		}
	}
	return { components, failures };
}
