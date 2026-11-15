// Reads the repo's components as Core (ADR 0024): `{ name: { path: text } }`, one entry per
// component, each holding the files of its folder (paths relative to components/, as the modules
// import each other: "add/add.js") or its single file ("clamp.js").
import { readFile, readdir } from "node:fs/promises";
import { componentFiles, componentName } from "./component-files.js";

export async function readCoreFiles(dir) {
	const core = {};
	for (const file of await componentFiles(dir)) {
		const folder = file.includes("/") ? file.slice(0, file.indexOf("/")) : null;
		const paths = folder ? (await readdir(`${dir}/${folder}`, { withFileTypes: true })).filter((entry) => entry.isFile()).map((entry) => `${folder}/${entry.name}`).sort() : [file];
		core[componentName(file)] = Object.fromEntries(await Promise.all(paths.map(async (path) => [path, await readFile(`${dir}/${path}`, "utf8")])));
	}
	return core;
}
