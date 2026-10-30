// Agent tools: what an agent can read and do, as plain functions over the Document service and
// view state. The MCP server (mcp.js) exposes each one as a tool; every tool takes a Document name.
//
// Agents edit exactly the way a browser does: through transactions, broadcast to every viewer.
// Browser tabs author as "tab-…" and the Board shows every other author as an agent, so an agent
// may name itself (default "agent") but never as a tab.

import { stat } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { componentFiles, componentName } from "./component-files.js";
import { addNode, moveNodes, removeNodes, connect, removeEdges, groupNodes, resizeNode, renameNode } from "../core/edits.js";

// The Board's edits an agent can name (copy and paste are clipboard gestures, not offered).
export const EDITS = { addNode, moveNodes, removeNodes, connect, removeEdges, groupNodes, resizeNode, renameNode };

export function createAgentTools({ documents, views, components, broadcast, results }) {
	async function commit(name, applied) {
		const entry = await applied;
		broadcast(name, entry);
		return entry;
	}

	return {
		getDocument: (name) => documents.read(name),

		// Either explicit `operations`, or one of the Board's edits by name with its arguments after
		// the Document, e.g. { edit: "moveNodes", args: [["n1"], 10, 0] }.
		applyTransaction: async (name, { name: transactionName, author, operations, edit, args = [] }) => {
			author = agent(author);
			let rename;
			if (edit !== undefined) {
				if (!Object.hasOwn(EDITS, edit)) throw new Error(`unknown edit "${edit}"; one of ${Object.keys(EDITS).join(", ")}`);
				const built = EDITS[edit](await documents.read(name), ...args);
				transactionName ??= built.name;
				operations = built.operations;
				rename = built.rename;
			}
			return commit(name, documents.apply(name, { name: transactionName, author, operations, rename }));
		},

		// Undoes the latest not-yet-undone transaction, whoever authored it.
		undo: async (name, { author } = {}) => commit(name, documents.undo(name, agent(author))),

		// The most recent `limit` Log entries, oldest first.
		getLog: async (name, { limit = 20 } = {}) => (await documents.log(name)).slice(-limit),

		// One viewer's view state (null if it has none), or every viewer's, keyed by viewer.
		getViewState: async (name, { viewer } = {}) => (viewer === undefined ? views.all(name) : views.get(name, viewer)),

		listDocuments: () => documents.list(),

		// Connected viewers, most recently active first, each with its view state (pan, zoom,
		// selection). `active` marks the most recently active real browser: what the user is on now.
		listViewers: ({ document } = {}) => {
			let active = true;
			return (results?.viewers() ?? [])
				.filter((v) => document === undefined || v.document === document)
				.map((v) => {
					const isActive = active && !v.headless;
					if (isActive) active = false;
					return { ...v, active: isActive, view: views.get(v.document, v.viewer) };
				});
		},

		// Components are the same for every Document; the name is accepted for a uniform interface.
		listComponents: (_name) => readComponents(components),

		getOutputs: (name, { node, viewer } = {}) => {
			if (typeof node !== "string" || !node) throw new Error("a node id is required");
			return results.getOutputs(name, { node, viewer });
		},
		screenshot: (name, { target = "view", node, viewer } = {}) => {
			if (!["view", "frame"].includes(target)) throw new Error("screenshot target must be view or frame");
			if (target === "frame" && !node) throw new Error("a Frame node id is required");
			return results.screenshot(name, { target, node, viewer });
		},
		reloadComponents: (name) => results.reloadComponents(name),
	};
}

// Imports every component file, fresh whenever it changes on disk. A file that fails to load is
// reported in `failures` by its file name, as the browser does.
async function readComponents(dir) {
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

function agent(author = "agent") {
	author = String(author);
	if (author.startsWith("tab-")) throw new Error(`an agent cannot author as a browser tab ("${author}")`);
	return author;
}
