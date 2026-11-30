// Agent tools: what an agent can read and do, as plain functions over a Document service (or, in the
// Worker, Document Durable Objects), view state and viewer results. Platform-free: the Worker
// (worker/agent-tools.js) hands in what it has.
// The MCP server (mcp-server.js) exposes each one as a tool; every tool takes a Document name (an id in the Worker).
//
// Agents edit exactly the way a browser does: through the Document room, which broadcasts each transaction to every viewer.
// Browser tabs author as "tab-…" and the Board shows every other author as an agent, so an agent
// may name itself (default "agent") but never as a tab.

import { addNode, moveNodes, removeNodes, connect, removeEdges, addToContainer, removeFromContainer, resizeNode, renameNode } from "../core/edits.js";
import { withEdgeOrder } from "../core/edge-order.js";
import { operationsError } from "../core/field-kinds.js";
import { reconcileOperations } from "../core/runs.js";

// The Board's edits an agent can name (copy and paste are clipboard gestures, not offered). Each is
// called as `EDITS[name](document, components, ...args)`: `components` (the loaded components map,
// possibly undefined) is injected for the edits that need it (Containers, ADR 0032), so an agent's
// `args` stay what the edit takes after the Document: moveNodes [ids, dx, dy, { ties }?],
// addToContainer [ids, container, { newId }?], removeFromContainer [ids].
export const EDITS = {
	addNode: (document, components, ...args) => addNode(document, ...args),
	moveNodes: (document, components, ids, dx, dy, options = {}) => moveNodes(document, ids, dx, dy, { ...options, components }),
	removeNodes: (document, components, ...args) => removeNodes(document, ...args),
	connect: (document, components, ...args) => connect(document, ...args),
	removeEdges: (document, components, ...args) => removeEdges(document, ...args),
	addToContainer,
	removeFromContainer,
	resizeNode: (document, components, ...args) => resizeNode(document, ...args),
	renameNode: (document, components, ...args) => renameNode(document, ...args),
};

// The edits look components up by the name a node gives (e.g. "core/group"); a catalog lists them.
const byName = (components) => (Array.isArray(components) ? Object.fromEntries(components.map((component) => [component.id, component])) : components);

// `listComponents(name)` answers { components, failures }. `views.get` and `views.all`, and
// `results.viewers`, may answer directly or with a promise.
// `library` (optional) is the Account's
// Library (library/library.js, or a Durable Object stub of it): it adds the file commands, and makes
// reloading components also take the Drafts a Document uses.
export function createAgentTools({ documents, views, listComponents, results, library, createDocument }) {
	return {
		// The cloud Worker only: makes an empty Document owned by the caller.
		...(createDocument && { createDocument: (name) => createDocument(name) }),

		getDocument: (name, position) => documents.read(name, position),

		// Either explicit `operations`, or one of the Board's edits by name with its arguments after
		// the Document, e.g. { edit: "moveNodes", args: [["n1"], 10, 0] }.
		applyTransaction: async (name, { name: transactionName, author, operations, edit, args = [] }) => {
			author = agent(author);
			let rename;
			if (edit !== undefined) {
				if (!Object.hasOwn(EDITS, edit)) throw new Error(`unknown edit "${edit}"; one of ${Object.keys(EDITS).join(", ")}`);
				const components = byName((await listComponents?.(name))?.components);
				const built = EDITS[edit](await documents.read(name), components, ...args);
				transactionName ??= built.name;
				operations = built.operations;
				rename = built.rename;
			} else if (Array.isArray(operations)) {
				// An edge inserted without an `order` key goes last on its input, as one the Board draws.
				const current = await documents.read(name);
				// A field of a structured kind (runs) must have the shape its kind says.
				const components = (await listComponents(name))?.components;
				const problem = operationsError(current, components, operations);
				if (problem) throw new Error(`invalid field value, ${problem}`);
				// `text` and `runs` of a styled node stay in agreement (a lone `text` is diffed into the runs).
				operations = reconcileOperations(current, components, operations);
				operations = withEdgeOrder(current, operations);
			}
			return documents.apply(name, { name: transactionName, author, operations, rename });
		},

		// Undoes the latest not-yet-undone transaction, whoever authored it.
		undo: async (name, { author } = {}) => documents.undo(name, agent(author)),

		// The most recent `limit` Log entries, oldest first.
		getLog: async (name, { limit = 20 } = {}) => {
			const log = await documents.log(name);
			const recent = log.slice(-limit);
			return recent.map((entry, i) => ({ ...entry, position: log.length - recent.length + i + 1 }));
		},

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
		exportFrame: (name, { node, format = "svg", dpi, viewer } = {}) => {
			if (typeof node !== "string" || !node) throw new Error("a Frame node id is required");
			if (!["svg", "png", "jpeg"].includes(format)) throw new Error("format must be svg, png or jpeg");
			if (dpi !== undefined && !(typeof dpi === "number" && dpi > 0 && dpi <= 2400)) throw new Error("dpi must be a number from 1 to 2400");
			return results.exportFrame(name, { node, format, dpi, viewer });
		},
		reloadComponents: library ? reloadWithLibrary : (name) => results.reloadComponents(name),

		// The Library's file commands, over paths `owner/name/…` (Drafts writable, `owner/name@<version>/…` read-only).
		...(library && {
			listFiles: (path = "") => library.ls(path),
			findFiles: (pattern, { path } = {}) => library.find(pattern, { path }),
			readFile: (path) => library.read(path),
			writeFile: (path, text) => library.write(path, text).then(() => ({ path })),
			makeFolder: (path) => library.mkdir(path).then(() => ({ path })),
			copyFile: (from, to) => library.cp(from, to).then(() => ({ from, to })),
			moveFile: (from, to) => library.mv(from, to).then(() => ({ from, to })),
			removeFile: (path) => library.rm(path).then(() => ({ path })),
		}),
	};

	// Takes the Drafts of the components the Document uses (one new version each when changed) and
	// updates the Document to them in one Transaction, which undoes like any other; then has open
	// tabs reload. The Document is changed even when no tab is connected.
	async function reloadWithLibrary(name, { author } = {}) {
		const { operations, ...reloaded } = await library.reload(await documents.read(name));
		if (operations.length) await documents.apply(name, { name: "reload components", author: agent(author), operations });
		try {
			return { ...(await results.reloadComponents(name)), ...reloaded };
		} catch (error) {
			// (an error crossing a Durable Object call loses its `code`, so the message says it too)
			if (!(error.code === "VIEWER_UNAVAILABLE" || /no viewer connected/.test(error.message)) || !operations.length) throw error;
			return { viewers: [], ...reloaded };
		}
	}
}

function agent(author = "agent") {
	author = String(author);
	if (author.startsWith("tab-")) throw new Error(`an agent cannot author as a browser tab ("${author}")`);
	return author;
}
