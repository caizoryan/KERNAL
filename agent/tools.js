// Agent tools: what an agent can read and do, as plain functions over a Document service (or, in the
// Worker, Document Durable Objects), view state and viewer results. Platform-free: the Node server
// (server/agent-tools.js) and the Worker (worker/agent-tools.js) each hand in what they have.
// The MCP server (mcp-server.js) exposes each one as a tool; every tool takes a Document name (an id in the Worker).
//
// Agents edit exactly the way a browser does: through the Document room, which broadcasts each transaction to every viewer.
// Browser tabs author as "tab-…" and the Board shows every other author as an agent, so an agent
// may name itself (default "agent") but never as a tab.

import { addNode, moveNodes, removeNodes, connect, removeEdges, groupNodes, resizeNode, renameNode } from "../core/edits.js";

// The Board's edits an agent can name (copy and paste are clipboard gestures, not offered).
export const EDITS = { addNode, moveNodes, removeNodes, connect, removeEdges, groupNodes, resizeNode, renameNode };

// `listComponents(name)` answers { components, failures }. `views.get` and `views.all`, and
// `results.viewers`, may answer directly or with a promise.
export function createAgentTools({ documents, views, listComponents, results }) {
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
			return documents.apply(name, { name: transactionName, author, operations, rename });
		},

		// Undoes the latest not-yet-undone transaction, whoever authored it.
		undo: async (name, { author } = {}) => documents.undo(name, agent(author)),

		// The most recent `limit` Log entries, oldest first.
		getLog: async (name, { limit = 20 } = {}) => (await documents.log(name)).slice(-limit),

		// One viewer's view state (null if it has none), or every viewer's, keyed by viewer.
		getViewState: async (name, { viewer } = {}) => (viewer === undefined ? views.all(name) : views.get(name, viewer)),

		listDocuments: () => documents.list(),

		// Connected viewers, most recently active first, each with its view state (pan, zoom,
		// selection). `active` marks the most recently active real browser: what the user is on now.
		listViewers: async ({ document } = {}) => {
			let active = true;
			const viewers = ((await results?.viewers({ document })) ?? []).filter((v) => document === undefined || v.document === document);
			return Promise.all(
				viewers.map(async (v) => {
					const isActive = active && !v.headless;
					if (isActive) active = false;
					return { ...v, active: isActive, view: await views.get(v.document, v.viewer) };
				})
			);
		},

		// Components are the same for every Document; the name is accepted for a uniform interface.
		listComponents,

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

function agent(author = "agent") {
	author = String(author);
	if (author.startsWith("tab-")) throw new Error(`an agent cannot author as a browser tab ("${author}")`);
	return author;
}
