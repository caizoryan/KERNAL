// The MCP server: exposes the agent tools (agent-tools.js) over MCP's Streamable HTTP transport at
// /mcp on the app's own port. Stateless: each request gets a fresh MCP server over the same tools.
// A thin adapter: names, descriptions and input schemas here; behaviour lives in agent-tools.js.

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { EDITS } from "./agent-tools.js";

const documentName = { type: "string", description: "The Document's name, as listed on the Documents page." };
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
		name: "list_components",
		description:
			"List the available components: id, schema (node data fields with kind and default), inputs and outputs. Also `failures`: component files that failed to load.",
		inputSchema: { type: "object", properties: { document: documentName } },
		call: (tools, { document }) => tools.listComponents(document),
	},
	{
		name: "apply_transaction",
		description:
			"Edit a Document with one named transaction, applied all-or-nothing, logged and shown live to every viewer. " +
			"Give either `operations`, or `edit` with `args` to use one of the Board's edits: " +
			'addNode [{ id, component, x, y }], moveNodes [ids, dx, dy], removeNodes [ids] (also removes their edges), ' +
			"connect [{ id, from: { node, output }, to: { node, input } }], removeEdges [ids], groupNodes [ids, { id, label }]. " +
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

function createMcpServer(tools) {
	const server = new Server({ name: "local-publisher", version: "0.1.0" }, { capabilities: { tools: {} } });
	server.setRequestHandler(ListToolsRequestSchema, () => ({
		tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
	}));
	server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
		const tool = TOOLS.find((tool) => tool.name === params.name);
		try {
			if (!tool) throw new Error(`unknown tool "${params.name}"`);
			const result = await tool.call(tools, params.arguments ?? {});
			return { content: [{ type: "text", text: JSON.stringify(result ?? null, null, "\t") }] };
		} catch (error) {
			return { isError: true, content: [{ type: "text", text: error.message }] };
		}
	});
	return server;
}

// Returns an http handler for /mcp requests.
export function createMcpHandler(tools, { port }) {
	return async function handle(request, response) {
		const transport = new StreamableHTTPServerTransport({
			sessionIdGenerator: undefined,
			enableJsonResponse: true,
			enableDnsRebindingProtection: true,
			allowedHosts: [`localhost:${port}`, `127.0.0.1:${port}`],
		});
		const server = createMcpServer(tools);
		response.on("close", () => {
			transport.close();
			server.close();
		});
		await server.connect(transport);
		await transport.handleRequest(request, response);
	};
}
