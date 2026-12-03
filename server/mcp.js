// Stateless MCP endpoint. Tools act as the caller and use D1 and the two Durable Objects directly.
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { allows, permission } from "./auth.js";
import { createDocument, documentOf, heldBy, libraryOf, listDocuments, versionsOf } from "./data.js";
import { fromBase64 } from "./http.js";

const string = { type: "string" };
const document = { type: "string", description: "The Document id as returned by list_documents." };
const viewer = { type: "string", description: "Optional id of a connected tab of your Account." };
const schema = (properties, required = []) => ({ type: "object", properties, required });
const docSchema = (properties = {}, required = []) => schema({ document, ...properties }, ["document", ...required]);
const tool = (name, description, inputSchema, run) => ({ name, description, inputSchema, run });
const text = (value) => ({ content: [{ type: "text", text: JSON.stringify(value ?? null, null, "\t") }] });
const file = (result) => result.base64 ? { content: [{ type: "image", data: result.base64, mimeType: result.format === "jpeg" ? "image/jpeg" : "image/png" }] } : text(result);

export async function handleMcp(request, env, account) {
	const library = libraryOf(env, account);
	const versions = versionsOf(env);
	const open = async (id, needed = "view") => {
		if (typeof id !== "string" || !/^[A-Za-z0-9-]{1,64}$/.test(id)) throw new Error("provide a Document id from list_documents");
		const role = await permission(env, account, id);
		if (!role || !allows(role, needed)) throw new Error("no such Document for you");
		return documentOf(env, id);
	};
	const libraryTool = (name, description, properties, required, run) => tool(name, description, schema(properties, required), run);
	const tools = [
		tool("list_documents", "List Documents you own or hold a Role on.", schema({}), () => listDocuments(env, account)),
		tool("create_document", "Create a blank Document and return its id.", schema({ name: string }), ({ name = "Untitled" }) => createDocument(env, account, name)),
		tool("get_document", "Read a Document's graph and pinned component versions.", docSchema({ position: { type: "integer", minimum: 0 } }), async ({ document, position }) => {
			const doc = await open(document);
			return (position === undefined ? await doc.read() : await doc.history(position)).document;
		}),
		tool("get_log", "Read the recent Log entries of a Document.", docSchema({ limit: { type: "integer", minimum: 1 } }), async ({ document, limit = 20 }) => {
			const { log } = await (await open(document)).read();
			return log.slice(-Math.min(100, Math.max(1, limit)));
		}),
		tool("list_viewers", "List your Account's open tabs for one Document.", docSchema(), async ({ document }) => (await (await open(document)).viewers()).filter((tab) => tab.account === account.id)),
		tool("get_view_state", "Read your Account's View state in an open tab.", docSchema({ viewer }, ["viewer"]), async ({ document, viewer }) => (await open(document)).view(account.id, viewer)),
		tool("list_components", "List stored component schemas, inputs, outputs and versions. Omit Document for current Core.", schema({ document }), async ({ document }) => {
			if (document !== undefined) await open(document);
			const held = document === undefined ? await versions.coreHeads() : await heldBy(env, document);
			return Object.fromEntries(await Promise.all(Object.entries(held).map(async ([name, version]) => [name, { version, ...(await versions.get(version))?.manifest }])));
		}),
		tool("get_outputs", "Read a tab's evaluated outputs. Requires a connected viewer of your Account.", docSchema({ node: string, viewer }), async ({ document, node, viewer }) => (await open(document)).getOutputs(account.id, { node, viewer })),
		tool("screenshot", "Capture a connected viewer's viewport or a Frame as a PNG.", docSchema({ target: { enum: ["view", "frame"] }, node: string, viewer }), async ({ document, target = "view", node, viewer }) => file(await (await open(document)).screenshot(account.id, { target, frame: node, viewer }))),
		tool("export_frame", "Export the Frame in a connected viewer as SVG, PNG or JPEG.", docSchema({ node: string, format: { enum: ["svg", "png", "jpeg"] }, dpi: { type: "number", minimum: 1 }, viewer }, ["node"]), async ({ document, node, format = "svg", dpi, viewer }) => file(await (await open(document)).exportFrame(account.id, { frame: node, format, dpi, viewer }))),
		tool("apply_transaction", "Apply one atomic graph edit. Each operation is set, insert or remove at a Document path.", docSchema({
			name: string,
			operations: { type: "array", items: { type: "object", properties: { type: { enum: ["set", "insert", "remove"] }, path: { type: "array", items: { anyOf: [string, { type: "integer" }] } }, value: {} }, required: ["type", "path"] } },
			rename: { type: "object", additionalProperties: string },
		}, ["operations"]), async ({ document, name = "Agent edit", operations, rename }) => (await open(document, "edit")).apply({ name, operations, rename }, account.remoteId ?? account.id)),
		tool("undo", "Undo the latest undoable Transaction by your Account.", docSchema(), async ({ document }) => (await open(document, "edit")).undo(account.remoteId ?? account.id)),
		libraryTool("list_files", "List Library files and folders at a path.", { path: string }, [], ({ path }) => library.ls(path)),
		libraryTool("find_files", "Find Library files matching a name or glob.", { pattern: string, path: string }, ["pattern"], ({ pattern, path }) => library.find(pattern, path)),
		libraryTool("read_file", "Read a Library file as text or base64.", { path: string }, ["path"], ({ path }) => library.read(path)),
		libraryTool("write_file", "Write text or base64 bytes to a file in your Draft.", { path: string, text: string, base64: string }, ["path"], ({ path, text, base64 }) => library.write(path, base64 === undefined ? text : fromBase64(base64))),
		libraryTool("make_folder", "Make a folder in your Library.", { path: string }, ["path"], ({ path }) => library.mkdir(path)),
		libraryTool("copy_file", "Copy a file or folder to your Library.", { from: string, to: string }, ["from", "to"], ({ from, to }) => library.cp(from, to)),
		libraryTool("move_file", "Rename or move a file or folder in your Library.", { from: string, to: string }, ["from", "to"], ({ from, to }) => library.mv(from, to)),
		libraryTool("remove_file", "Remove a file or folder from your Library.", { path: string }, ["path"], ({ path }) => library.rm(path)),
		libraryTool("duplicate_component", "Duplicate a version or component as a Draft in your Library.", { source: string, name: string }, ["source", "name"], ({ source, name }) => library.duplicate(source, name)),
		libraryTool("publish_component", "Publish the files in a Draft as an immutable component version.", { name: string, manifest: { type: "object" } }, ["name", "manifest"], ({ name, manifest }) => library.publish(name, manifest)),
	];
	const server = new Server({ name: "local-publisher", version: "2.0.0" }, { capabilities: { tools: {} } });
	server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) }));
	server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
		try {
			const tool = tools.find(({ name }) => name === params.name);
			if (!tool) throw new Error(`unknown tool "${params.name}"`);
			const args = params.arguments ?? {};
			for (const key of tool.inputSchema.required) if (!Object.hasOwn(args, key)) throw new Error(`provide "${key}"`);
			const result = await tool.run(args);
			return result?.content ? result : text(result);
		} catch (error) {
			return { isError: true, content: [{ type: "text", text: error.message }] };
		}
	});
	const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
	await server.connect(transport);
	try {
		return await transport.handleRequest(request);
	} finally {
		await server.close();
	}
}
