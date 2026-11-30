// The MCP server, platform-free: names, descriptions and input schemas for the agent tools
// (tools.js), whose behaviour lives there. The host (worker/mcp.js) gives a request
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

const path = (description) => ({ type: "string", description });
const FILES = "A path `owner/name/…`: a file of a component's Draft (writable), `owner/name@<version id>/…` for an earlier version (read-only), `core/…` for Core (read-only).";

// The Library's file commands (agent/tools.js): offered only when the host has a Library.
function fileTools() {
	const file = (name, description, properties, required, call) => ({ name, library: true, description, inputSchema: { type: "object", properties, required }, call });
	return [
		file("list_files", "List what is directly under a Library path: \"\" for owners, an owner for its components, `owner/name` for a component's files and folders.", { path: path(FILES) }, [], (tools, { path }) => tools.listFiles(path)),
		file("find_files", "Find file paths in the Library by glob (`*` within a folder, `**` across folders, `?`; a pattern with no \"/\" matches file names) or by part of a path.", { pattern: path("e.g. \"aaryan/**/*.svg\" or \"ribbon\"."), path: path("Only under this path.") }, ["pattern"], (tools, { pattern, path }) => tools.findFiles(pattern, { path })),
		file("read_file", "Read a file of a component: its Draft, an earlier version, or Core.", { path: path(FILES) }, ["path"], (tools, { path }) => tools.readFile(path)),
		file(
			"write_file",
			"Write a file in a component's Draft, making the component if it is new (under your own name). Writing does not make a version: reload components for a Document does. A component of one file is `<name>.js`; one of several is a folder whose main module is `<name>.js` (its modules import `../../core/…`).",
			{ path: path(FILES), text: { type: "string" } },
			["path", "text"],
			(tools, { path, text }) => tools.writeFile(path, text)
		),
		file("make_folder", "Make a folder in a component's Draft.", { path: path(FILES) }, ["path"], (tools, { path }) => tools.makeFolder(path)),
		file("copy_file", "Copy a file, folder or whole component (to a component not yet there: this is how Core or another component is duplicated).", { from: path(FILES), to: path(FILES) }, ["from", "to"], (tools, { from, to }) => tools.copyFile(from, to)),
		file("move_file", "Move a file or folder within the Drafts. A component is not renamed: copy it to make a new one.", { from: path(FILES), to: path(FILES) }, ["from", "to"], (tools, { from, to }) => tools.moveFile(from, to)),
		file("remove_file", "Remove a file or folder from a Draft, or a whole component from your Library (its versions stay).", { path: path(FILES) }, ["path"], (tools, { path }) => tools.removeFile(path)),
	];
}

const TOOLS = [
	{
		name: "get_document",
		description:
			"Read a Document: nodes keyed by id ({ component, x, y, data }), edges keyed by id ({ from: { node, output }, to: { node, input }, order }; `order` is a key giving the order of the edges into one input, sorted as strings, and an edge inserted without one goes last), variables and functions.",
		inputSchema: {
			type: "object",
			properties: {
				document: documentName,
				position: { type: "integer", minimum: 0, description: "Read after the first N Log entries (0 is before any entries). Omit for the current Document." },
			},
			required: ["document"],
		},
		call: (tools, { document, position }) => {
			if (position !== undefined && (!Number.isInteger(position) || position < 0)) throw new Error("position must be a nonnegative integer");
			return tools.getDocument(document, position);
		},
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
		name: "create_document",
		create: true,
		description: "Make a new, empty Document owned by your Account (cloud only). Returns its id; pass it to the other tools.",
		inputSchema: { type: "object", properties: { name: { type: "string", description: "A label for the Document (default Untitled)." } } },
		call: (tools, { name }) => tools.createDocument(name),
	},
	{
		name: "list_documents",
		description: "List all Documents: each Document's id, name (a label, not unique), created and updated.",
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
		name: "export_frame",
		description:
			"Export a Frame's artwork as a file, the same file its SVG, PNG and JPEG buttons download: drawn from the Frame's evaluated marks, whole whatever the zoom or scroll. `format` is svg (the default; the markup as text), png or jpeg (an image at `dpi`, default the Frame's own; JPEG has a white background). Bitmap marks (a shader's or a ribbon's output) are embedded as PNG data in an SVG. Needs an open browser tab; otherwise a headless client.",
		inputSchema: {
			type: "object",
			properties: {
				document: documentName,
				node: { type: "string", description: "The Frame's node id." },
				format: { type: "string", enum: ["svg", "png", "jpeg"], default: "svg" },
				dpi: { type: "number", description: "PNG and JPEG only: dots per inch, 72 being one pixel per point. Default the Frame's `dpi`." },
				viewer,
			},
			required: ["document", "node"],
		},
		noHeadless:
			"Export a Frame's artwork as a file, the same file its SVG, PNG and JPEG buttons download: drawn from the Frame's evaluated marks, whole whatever the zoom or scroll. `format` is svg (the default; the markup as text), png or jpeg (an image at `dpi`, default the Frame's own; JPEG has a white background). Bitmap marks (a shader's or a ribbon's output) are embedded as PNG data in an SVG. Needs a browser tab that has the Document open: answers \"no viewer connected\" otherwise.",
		call: (tools, { document, node, format, dpi, viewer }) => tools.exportFrame(document, { node, format, dpi, viewer }),
		file: true,
	},
	{
		name: "reload_components",
		description:
			"Reload component modules from disk in connected app clients without reloading their Documents. Rebuilds controls and re-evaluates nodes, including newly added components. Starts a headless client if the requested Document has no viewer.",
		inputSchema: { type: "object", properties: { document: documentName }, required: ["document"] },
		noHeadless:
			"Reload component modules in the browser tabs that have the Document open, without reloading their Documents. Rebuilds controls and re-evaluates nodes, including newly added components. Answers \"no viewer connected\" when no tab has it open.",
		// With a Library (the cloud Worker) it also takes Drafts; this is what the tool says then.
		withLibrary:
			"Reload components for a Document: each component it uses whose Draft changed becomes one new Component version and the Document is updated to it (one undoable Transaction named \"reload components\"; a component with a Draft but no version yet is held for the first time). Then open browser tabs reload their modules. Returns `updated` { component: version id }, `made` (components given a new version now) and `skipped` ({ component, reason }). Answers the same without tabs open; the Document is still updated.",
		call: (tools, { document }) => tools.reloadComponents(document),
	},

	...fileTools(),

	{
		name: "apply_transaction",
		description:
			"Edit a Document with one named transaction, applied all-or-nothing, logged and shown live to every viewer. " +
			"Give either `operations`, or `edit` with `args` to use one of the Board's edits: " +
			"addNode [{ id, component, x, y }], moveNodes [ids, dx, dy] (a moved Container carries all its members), removeNodes [ids] (also removes their edges), " +
			"connect [{ id, from: { node, output }, to: { node, input }, reference? }] (reference: true makes a Reference: an edge the Board draws only while an end is selected; a Reference may take `from: { variable: \"name\" }` for a Variable, or `from: { node, field }` for the value a node's field holds (a Field Reference, `#node.field`), with `to.input`; `from: { expression: \"@circle.x + 15\" }` makes an Expression (ADR 0029: numbers, \"text\", #colours, @node.output, #node.field, @variable, + - * / % ^, min max abs round floor ceil sqrt sin cos rgb hsl mix alpha, pi) replacing what fed `to.input`; text that doesn't parse is refused), removeEdges [ids], addToContainer [ids, container] (makes the nodes members of a Container node, a component that exports `container`: wires each one\'s compatible output into the Container\'s drop input, as a Stub edge, or makes it a member only when none fits; moving from another Container drops the old Stub; refused for a loop or a non-Container; ADR 0032), removeFromContainer [ids] (takes the nodes out of their Containers and removes their Stub edges only), resizeNode [id, { x, y, width, height }], renameNode [id, newId]. " +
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
	// The file commands exist only where there is a Library.
	const offered = () => TOOLS.filter((tool) => (!tool.library || tools.writeFile) && (!tool.create || tools.createDocument));
	server.setRequestHandler(ListToolsRequestSchema, () => ({
		tools: offered().map(({ name, description, noHeadless, withLibrary, inputSchema }) => ({
			name,
			description: (tools.writeFile && withLibrary) || (headless ? description : (noHeadless ?? description)),
			inputSchema,
		})),
	}));
	server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
		const tool = offered().find((tool) => tool.name === params.name);
		try {
			if (!tool) throw new Error(`unknown tool "${params.name}"`);
			const result = await tool.call(tools, params.arguments ?? {});
			if (tool.file && "text" in result) {
				const { text, ...metadata } = result;
				return {
					content: [
						{ type: "text", text },
						{ type: "text", text: JSON.stringify(metadata) },
					],
				};
			}
			if (tool.image || tool.file) {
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
