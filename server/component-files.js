// Where component modules live under components/: a flat `<id>.js`, or a folder `<id>/` holding
// `<id>.js` beside that component's Display and helpers. Folders without a matching `<id>.js`
// (shared helpers) are not components. Returns paths relative to the folder, sorted.
import { readdir } from "node:fs/promises";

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
