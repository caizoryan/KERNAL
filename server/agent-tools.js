// The Node server's agent tools: the shared tools (agent/tools.js) over the Document service,
// with components imported from a directory on disk.

import { stat } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { componentFiles, componentName } from "./component-files.js";
import { createAgentTools as createTools } from "../agent/tools.js";

export { EDITS } from "../agent/tools.js";

export function createAgentTools({ documents, views, components, results }) {
	// Components are the same for every Document; the name is accepted for a uniform interface.
	return createTools({ documents, views, results, listComponents: (_name) => readComponents(components) });
}

// Imports every component file, fresh whenever it changes on disk. A file that fails to load is
// reported in `failures` by its file name, as the browser does.
export async function readComponents(dir) {
	const files = await componentFiles(dir);
	const components = [];
	const failures = {};
	for (const file of files) {
		const path = join(dir, file);
		try {
			const url = `${pathToFileURL(path)}?v=${(await stat(path)).mtimeMs}`;
			const { id, schema = {}, inputs = {}, outputs = {} } = await import(url);
			components.push({ id, schema, inputs, outputs });
		} catch (error) {
			failures[componentName(file)] = `${file} failed to load: ${error.message}`;
		}
	}
	return { components, failures };
}
