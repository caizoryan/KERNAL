// The MCP server, platform-free: names, descriptions and input schemas for the agent tools
// (tools.js), whose behaviour lives there. Each host (server/mcp.js, worker/mcp.js) gives a request
// a fresh server over its tools, and a transport for its kind of request.

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { EDITS } from "./tools.js";

const documentName = { type: "string", description: "The Document's name (its id on the cloud Worker), as listed on the Documents page." };
const viewer = {
	type: "string",
	description: "Optional viewer id. Prefer this open browser; otherwise reproduce its saved view in a headless client.",
};
const author = {
	type: "string",
	description: 'Who the edit is from, shown on the Board (default "agent"). May not start with "tab-".',
};
const operation = {
	type: "object",
	description:
		'set, insert or remove at a path in the Document, e.g. { "type": "set", "path": ["nodes", "n1", "data", "value"], "value": 3 }. ' +
		"insert needs the path not to exist yet; set and remove need it to exist.",
	properties: {
		type: { type: "string", enum: ["set", "insert", "remove"] },
		path: { type: "array", items: { type: ["string", "number"] } },
		value: {},
	},
	required: ["type", "path"],
};

const TOOLS = [
	{
		name: "get_document",
		description:
			"Read a Document: nodes keyed by id ({ component, x, y, data }), edges keyed by id ({ from: { node, output }, to: { node, input } }), variables and functions.",
		inputSchema: { type: "object", properties: { document: documentName }, required: ["document"] },
		call: (tools, { document }) => tools.getDocument(document),
	},
	{
		name: "get_log",
		description: "Read the most recent Log entries (oldest first): position, transaction name, author, operations and inverse.",
		inputSchema: {
			type: "object",
			properties: { document: documentName, limit: { type: "integer", minimum: 1, description: "How many entries (default 20)." } },
			required: ["document"],
		},
		call: (tools, { document, limit }) => tools.getLog(document, { limit }),
	},
	{
		name: "get_view_state",
		description:
			"Read how viewers are looking at a Document (pan, zoom, selection, open panels). With `viewer`, that viewer's view state (null if none); without, every viewer's, keyed by viewer.",
		inputSchema: {
			type: "object",
			properties: { document: documentName, viewer: { type: "string", description: 'A viewer id, e.g. "tab-1a2b3c4d".' } },
			required: ["document"],
		},
		call: (tools, { document, viewer }) => tools.getViewState(document, { viewer }),
	},
	{
		name: "list_documents",
		description: "List all Documents: under the Node server their names; under the Worker each Document's id, name (a label, not unique), created and updated.",
		inputSchema: { type: "object", properties: {} },
		call: (tools) => tools.listDocuments(),
	},
	{
		name: "list_viewers",
		description:
			"List connected viewers (open browsers and headless clients), most recently active first: document, viewer id, headless, lastActive (ms epoch), `active` (true for the real browser the user most recently interacted with: their current Document) and its view state including selection. Optionally filter by Document.",
		inputSchema: { type: "object", properties: { document: { type: "string", description: "Only viewers of this Document." } } },
		call: (tools, { document }) => tools.listViewers({ document }),
	},
	{
		name: "list_components",
		description:
			"List the available components: id, schema (node data fields with kind and default), inputs and outputs. Also `failures`: component files that failed to load.",
		inputSchema: { type: "object", properties: { document: documentName } },
		call: (tools, { document }) => tools.listComponents(document),
	},

	{
		name: "get_outputs",
		description:
			"Read a node's evaluated outputs or error from an open browser, or a headless app client when none is available. Includes the viewer, source and clock time.",
		inputSchema: {
			type: "object",
			properties: { document: documentName, node: { type: "string" }, viewer },
			required: ["document", "node"],
		},
		noHeadless:
			"Read a node's evaluated outputs or error from a browser tab that has the Document open. Includes the viewer, source and clock time. Answers \"no viewer connected\" when no tab has it open.",
		call: (tools, { document, node, viewer }) => tools.getOutputs(document, { node, viewer }),
	},
	{
		name: "screenshot",
		description:
			"Capture the current viewer viewport or a Frame's artwork as a PNG image. Uses an open browser first, otherwise a headless client. A frame target requires its node id.",
		inputSchema: {
			type: "object",
			properties: {
				document: documentName,
				target: { type: "string", enum: ["view", "frame"], default: "view" },
				node: { type: "string" },
				viewer,
			},
			required: ["document"],
		},
		noHeadless:
			"Capture the current viewport of a browser tab that has the Document open, or a Frame's artwork, as a PNG image. A frame target requires its node id. Answers \"no viewer connected\" when no tab has it open.",
		call: (tools, { document, target, node, viewer }) => tools.screenshot(document, { target, node, viewer }),
		image: true,
	},
	{
		name: "reload_components",
		description:
			"Reload component modules from disk in connected app clients without reloading their Documents. Rebuilds controls and re-evaluates nodes, including newly added components. Starts a headless client if the requested Document has no viewer.",
		inputSchema: { type: "object", properties: { document: documentName }, required: ["document"] },
		noHeadless:
			"Reload component modules in the browser tabs that have the Document open, without reloading their Documents. Rebuilds controls and re-evaluates nodes, including newly added components. Answers \"no viewer connected\" when no tab has it open.",
		call: (tools, { document }) => tools.reloadComponents(document),
	},

	{
		name: "apply_transaction",
		description:
			"Edit a Document with one named transaction, applied all-or-nothing, logged and shown live to every viewer. " +
			"Give either `operations`, or `edit` with `args` to use one of the Board's edits: " +
			"addNode [{ id, component, x, y }], moveNodes [ids, dx, dy], removeNodes [ids] (also removes their edges), " +
			"connect [{ id, from: { node, output }, to: { node, input }, reference? }] (reference: true makes a Reference: an edge the Board draws only while an end is selected; a Reference may take `from: { variable: \"name\" }` for a Variable, with `to.input`), removeEdges [ids], groupNodes [ids, { id, label }], resizeNode [id, { x, y, width, height }], renameNode [id, newId]. " +
			"Returns the Log entry.",
		inputSchema: {
			type: "object",
			properties: {
				document: documentName,
				name: { type: "string", description: 'What the transaction does, e.g. "set radius". Defaults to the edit\'s name.' },
				operations: { type: "array", items: operation },
				edit: { type: "string", enum: Object.keys(EDITS) },
				args: { type: "array", description: "The edit's arguments, after the Document." },
				author,
			},
			required: ["document"],
		},
		call: (tools, { document, ...transaction }) => tools.applyTransaction(document, transaction),
	},
	{
		name: "undo",
		description: "Undo the most recent not-yet-undone transaction in a Document, whoever authored it. Returns the Log entry.",
		inputSchema: { type: "object", properties: { document: documentName, author }, required: ["document"] },
		call: (tools, { document, author }) => tools.undo(document, { author }),
	},
];

// `headless: false` (the Worker) describes the result tools as answered by open tabs only.
export function createMcpServer(tools, { headless = true } = {}) {
	const server = new Server({ name: "local-publisher", version: "0.1.0" }, { capabilities: { tools: {} } });
	server.setRequestHandler(ListToolsRequestSchema, () => ({
		tools: TOOLS.map(({ name, description, noHeadless, inputSchema }) => ({
			name,
			description: headless ? description : (noHeadless ?? description),
			inputSchema,
		})),
	}));
	server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
		const tool = TOOLS.find((tool) => tool.name === params.name);
		try {
			if (!tool) throw new Error(`unknown tool "${params.name}"`);
			const result = await tool.call(tools, params.arguments ?? {});
			if (tool.image) {
				const { data, mimeType, ...metadata } = result;
				return {
					content: [
						{ type: "image", data, mimeType },
						{ type: "text", text: JSON.stringify(metadata) },
					],
				};
			}
			return { content: [{ type: "text", text: JSON.stringify(result ?? null, null, "\t") }] };
		} catch (error) {
			return { isError: true, content: [{ type: "text", text: error.message }] };
		}
	});
	return server;
}
