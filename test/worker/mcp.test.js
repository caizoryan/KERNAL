// The Worker's MCP endpoint, whole: a real MCP client talks to /mcp over http while websocket
// clients play the part of browser tabs (including answering result requests, as a tab does).

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createTestHarness } from "wrangler";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const server = createTestHarness({ workers: [{ configPath: "./wrangler.jsonc" }] });
let url;
before(async () => (url = (await server.listen()).url));
after(() => server.close());

const create = async () => (await (await fetch(new URL("/api/documents", url), { method: "POST", body: "{}" })).json()).id;

async function agent() {
	const client = new Client({ name: "test-agent", version: "0" });
	await client.connect(new StreamableHTTPClientTransport(new URL("/mcp", url)));
	return {
		client,
		// Calls a tool; a tool error throws, so a test reads like a success unless it expects the error.
		async call(name, args = {}) {
			const result = await client.callTool({ name, arguments: args });
			const text = result.content.find((part) => part.type === "text")?.text ?? "";
			if (result.isError) throw new Error(text);
			return { ...result, value: /^[\[{]|^null$/.test(text) ? JSON.parse(text) : text };
		},
		close: () => client.close(),
	};
}

// A tab: a websocket that has subscribed to a Document, keeping every message it receives.
async function tab(id, name) {
	const socket = new WebSocket(new URL(`/ws?document=${id}`, url.href.replace("http", "ws")));
	const messages = [];
	socket.addEventListener("message", ({ data }) => messages.push(JSON.parse(data)));
	await new Promise((resolve, reject) => {
		socket.addEventListener("open", resolve);
		socket.addEventListener("error", () => reject(new Error("websocket failed")));
	});
	socket.send(JSON.stringify({ type: "subscribe", document: id, viewer: name }));
	return {
		messages,
		send: (message) => socket.send(JSON.stringify(message)),
		close: () => socket.close(),
		// Answers result requests the way a tab does: `answer(request)` returns the result.
		answerRequests(answer) {
			socket.addEventListener("message", async ({ data }) => {
				const message = JSON.parse(data);
				if (message.type !== "request") return;
				try {
					socket.send(JSON.stringify({ type: "response", id: message.id, result: await answer(message) }));
				} catch (error) {
					socket.send(JSON.stringify({ type: "response", id: message.id, error: error.message }));
				}
			});
		},
		async next(type, skip = 0) {
			return until(() => messages.filter((message) => message.type === type)[skip], `${type} #${skip}; got ${messages.map((m) => m.type)}`);
		},
	};
}

async function until(find, what) {
	for (let tries = 0; tries < 100; tries++) {
		const found = await find();
		if (found) return found;
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
	throw new Error(`timed out waiting for ${what}`);
}

const addNumber = (key, value = 3) => ({
	name: "add number",
	operations: [{ type: "insert", path: ["nodes", key], value: { component: "number", x: 0, y: 0, data: { value } } }],
});

test("an agent reads a Document by id and its edit appears live in an open tab", async () => {
	const id = await create();
	const watcher = await tab(id, "tab-watcher");
	await watcher.next("document");
	const mcp = await agent();

	const tools = (await mcp.client.listTools()).tools.map((tool) => tool.name);
	assert.ok(tools.includes("apply_transaction") && tools.includes("get_document") && tools.includes("screenshot"));
	assert.deepEqual((await mcp.call("get_document", { document: id })).value, { nodes: {}, edges: {}, variables: {}, functions: {}, components: {} });

	const { value: entry } = await mcp.call("apply_transaction", { document: id, ...addNumber("n1") });

	assert.equal(entry.author, "agent");
	assert.deepEqual((await watcher.next("transaction")).entry, entry);
	assert.equal((await mcp.call("get_document", { document: id })).value.nodes.n1.data.value, 3);
	await mcp.close();
	watcher.close();
});

test("get_document advertises an optional nonnegative integer position and rejects invalid values", async (t) => {
	const id = await create();
	const mcp = await agent();
	t.after(() => mcp.close());

	const { tools } = await mcp.client.listTools();
	const { inputSchema } = tools.find((tool) => tool.name === "get_document");
	assert.deepEqual(inputSchema.required, ["document"]);
	assert.equal(inputSchema.properties.position.type, "integer");
	assert.equal(inputSchema.properties.position.minimum, 0);
	for (const position of [-1, 0.5, "1", null, true]) {
		await assert.rejects(mcp.call("get_document", { document: id, position }), /position must be a nonnegative integer/);
	}
});

test("get_document reads Log positions without a tab and leaves the Log unchanged", async (t) => {
	const id = await create();
	const mcp = await agent();
	t.after(() => mcp.close());
	const read = async (args = {}) => (await mcp.call("get_document", { document: id, ...args })).value;

	const initial = await read();
	const { value: first } = await mcp.call("apply_transaction", { document: id, ...addNumber("n1") });
	const afterFirst = await read();
	const { value: second } = await mcp.call("apply_transaction", {
		document: id,
		name: "set number",
		operations: [{ type: "set", path: ["nodes", "n1", "data", "value"], value: 9 }],
	});
	const current = await read();

	assert.deepEqual(await read({ position: 0 }), initial);
	assert.deepEqual(await read({ position: first.position }), afterFirst);
	assert.deepEqual(await read({ position: second.position }), current);
	assert.notDeepEqual(afterFirst, current);
	await assert.rejects(read({ position: second.position + 1 }), /position/i);
	assert.deepEqual(await read(), current);
	assert.deepEqual((await mcp.call("get_log", { document: id })).value, [first, second]);
});

test("an agent lists the Documents by id, with their labels", async () => {
	const [first, second] = [await create(), await create()];
	const mcp = await agent();
	const listed = (await mcp.call("list_documents")).value;
	const ids = listed.map((document) => document.id);
	assert.ok(ids.includes(first) && ids.includes(second));
	assert.ok(listed.every((document) => typeof document.name === "string"));
	await mcp.close();
});

test("an agent undoes an edit, and every tab sees the undo", async () => {
	const id = await create();
	const watcher = await tab(id, "tab-watcher");
	await watcher.next("document");
	const mcp = await agent();
	await mcp.call("apply_transaction", { document: id, ...addNumber("n1") });

	const { value: undone } = await mcp.call("undo", { document: id });

	assert.equal(undone.name, "undo add number");
	assert.deepEqual((await watcher.next("transaction", 1)).entry, undone);
	assert.deepEqual((await mcp.call("get_document", { document: id })).value.nodes, {});
	assert.deepEqual((await mcp.call("get_log", { document: id })).value.map((entry) => entry.name), ["add number", "undo add number"]);
	await mcp.close();
	watcher.close();
});

test("an agent applies a named edit, cannot author as a tab, and cannot read a Document that does not exist", async () => {
	const id = await create();
	const mcp = await agent();
	await mcp.call("apply_transaction", { document: id, edit: "addNode", args: [{ id: "n1", component: "number", x: 1, y: 2 }] });
	assert.equal((await mcp.call("get_document", { document: id })).value.nodes.n1.x, 1);
	await assert.rejects(mcp.call("apply_transaction", { document: id, author: "tab-1", operations: [] }), /tab-/);
	await assert.rejects(mcp.call("get_document", { document: "f".repeat(32) }), /no Document/);
	await assert.rejects(mcp.call("get_document", { document: "f".repeat(32), position: 0 }), /no Document/);
	await mcp.close();
});

test("an agent placing a Core node makes the Document hold the newest version of that component", async () => {
	const id = await create();
	const mcp = await agent();
	await mcp.call("apply_transaction", { document: id, edit: "addNode", args: [{ id: "n1", component: "core/add", x: 1, y: 2 }] });
	const document = (await mcp.call("get_document", { document: id })).value;
	const offered = await (await fetch(new URL("/api/component-versions", url))).json();
	assert.equal(document.nodes.n1.component, "core/add");
	assert.deepEqual(document.components, { "core/add": offered["core/add"].id });
	assert.equal((await mcp.call("get_log", { document: id })).value.length, 1, "one Transaction, so one undo");
	await mcp.close();
});

test("an agent placing a node by a bare Core name gets that Core component, held, not an unknown one", async () => {
	const id = await create();
	const mcp = await agent();
	await mcp.call("apply_transaction", { document: id, edit: "addNode", args: [{ id: "box", component: "rect", x: 0, y: 0 }] });
	const document = (await mcp.call("get_document", { document: id })).value;
	const offered = await (await fetch(new URL("/api/component-versions", url))).json();
	assert.equal(document.nodes.box.component, "core/rect");
	assert.deepEqual(document.components, { "core/rect": offered["core/rect"].id });
	await mcp.close();
});

test("a Document whose nodes name Core components bare is repaired when a tab opens it", async () => {
	const id = await create();
	const mcp = await agent();
	// Replacing the whole nodes map is how such a Document looked before agents' names were owned.
	await mcp.call("apply_transaction", { document: id, operations: [{ type: "set", path: ["nodes"], value: { box: { component: "rect", x: 0, y: 0, data: {} } } }] });
	assert.equal((await mcp.call("get_document", { document: id })).value.nodes.box.component, "rect");
	const watcher = await tab(id, "tab-repair");
	await watcher.next("document");
	const repaired = await until(async () => {
		const document = (await mcp.call("get_document", { document: id })).value;
		return document.nodes.box.component === "core/rect" && document.components["core/rect"] ? document : null;
	}, "the repair");
	assert.ok(repaired);
	await mcp.close();
	watcher.close();
});

test("an agent reads view state and lists the connected viewers with the tab's view", async () => {
	const id = await create();
	const watcher = await tab(id, "tab-a");
	await watcher.next("document");
	watcher.send({ type: "view", view: { pan: { x: 1, y: 2 }, zoom: 2, selection: ["n1"], panels: {} } });
	const mcp = await agent();
	const view = async () => (await mcp.call("get_view_state", { document: id, viewer: "tab-a" })).value;
	for (let tries = 0; tries < 50 && !(await view()); tries++) await new Promise((resolve) => setTimeout(resolve, 50));

	assert.equal((await view()).zoom, 2);
	const viewers = (await mcp.call("list_viewers", { document: id })).value;
	assert.deepEqual(viewers.map((v) => [v.document, v.viewer, v.headless, v.active, v.view.selection]), [[id, "tab-a", false, true, ["n1"]]]);
	await mcp.close();
	watcher.close();
});

test("an agent lists the components with their schemas, inputs and outputs", async () => {
	const mcp = await agent();
	const { components } = (await mcp.call("list_components", {})).value;
	// Named by owner, as the Board places them: an agent copying the name gets a node that runs.
	assert.deepEqual(components.find((component) => component.id === "core/number"), {
		id: "core/number",
		schema: { value: { kind: "number", default: 1 } },
		inputs: { value: { kind: "number" } },
		outputs: { value: { kind: "number" } },
	});
	await mcp.close();
});

test("outputs and screenshots are asked of the tab that has the Document open", async () => {
	const id = await create();
	const watcher = await tab(id, "tab-a");
	await watcher.next("document");
	const requests = [];
	watcher.answerRequests((request) => {
		requests.push(request);
		if (request.method === "get_outputs") return { outputs: { value: 3 }, clock: 0 };
		if (request.method === "screenshot") return { data: "iVBORw0KGgo=", mimeType: "image/png", width: 1, height: 1 };
		throw new Error(`unexpected ${request.method}`);
	});
	const mcp = await agent();
	await mcp.call("apply_transaction", { document: id, ...addNumber("n1") });

	const outputs = (await mcp.call("get_outputs", { document: id, node: "n1" })).value;
	assert.deepEqual(outputs, { outputs: { value: 3 }, clock: 0, viewer: "tab-a", source: "browser" });
	assert.equal(requests[0].position, 1);
	assert.equal(requests[0].params.node, "n1");

	const shot = await mcp.client.callTool({ name: "screenshot", arguments: { document: id } });
	assert.ok(!shot.isError);
	assert.deepEqual(shot.content[0], { type: "image", data: "iVBORw0KGgo=", mimeType: "image/png" });
	assert.deepEqual(JSON.parse(shot.content[1].text), { width: 1, height: 1, viewer: "tab-a", source: "browser" });
	await mcp.close();
	watcher.close();
});

test("a Frame is exported as SVG text or a PNG image by the tab that has the Document open", async () => {
	const id = await create();
	const watcher = await tab(id, "tab-a");
	await watcher.next("document");
	const requests = [];
	watcher.answerRequests((request) => {
		requests.push(request);
		if (request.method !== "export_frame") throw new Error(`unexpected ${request.method}`);
		if (request.params.format === "svg") return { format: "svg", mimeType: "image/svg+xml", text: "<svg/>", width: 10, height: 20 };
		return { format: "png", mimeType: "image/png", data: "iVBORw0KGgo=", width: 10, height: 20, dpi: 144, pixelWidth: 20, pixelHeight: 40 };
	});
	const mcp = await agent();

	const svg = await mcp.client.callTool({ name: "export_frame", arguments: { document: id, node: "f1" } });
	assert.ok(!svg.isError);
	assert.deepEqual(svg.content[0], { type: "text", text: "<svg/>" });
	assert.deepEqual(JSON.parse(svg.content[1].text), { format: "svg", mimeType: "image/svg+xml", width: 10, height: 20, viewer: "tab-a", source: "browser" });
	assert.equal(requests[0].params.node, "f1");
	assert.equal(requests[0].params.format, "svg");

	const png = await mcp.client.callTool({ name: "export_frame", arguments: { document: id, node: "f1", format: "png", dpi: 144 } });
	assert.ok(!png.isError);
	assert.deepEqual(png.content[0], { type: "image", data: "iVBORw0KGgo=", mimeType: "image/png" });
	assert.equal(JSON.parse(png.content[1].text).pixelWidth, 20);
	assert.equal(requests[1].params.dpi, 144);

	await assert.rejects(mcp.call("export_frame", { document: id, node: "f1", format: "gif" }), /format must be svg, png or jpeg/);
	await mcp.close();
	watcher.close();
});

test("with no tab open, outputs, screenshots and reload answer no viewer connected, and nothing is launched", async () => {
	const id = await create();
	const mcp = await agent();
	await assert.rejects(mcp.call("get_outputs", { document: id, node: "n1" }), /no viewer connected/);
	await assert.rejects(mcp.call("screenshot", { document: id }), /no viewer connected/);
	await assert.rejects(mcp.call("export_frame", { document: id, node: "f1" }), /no viewer connected/);
	await assert.rejects(mcp.call("reload_components", { document: id }), /no viewer connected/);
	// a tab that closed is no viewer
	const gone = await tab(id, "tab-gone");
	await gone.next("document");
	gone.close();
	await new Promise((resolve) => setTimeout(resolve, 200));
	await assert.rejects(mcp.call("get_outputs", { document: id, node: "n1" }), /no viewer connected/);
	await mcp.close();
});

test("a tab's error answer reaches the agent, and a viewer that is not connected is not substituted", async () => {
	const id = await create();
	const watcher = await tab(id, "tab-a");
	await watcher.next("document");
	watcher.answerRequests(() => {
		throw new Error("node n9 does not exist");
	});
	const mcp = await agent();
	await assert.rejects(mcp.call("get_outputs", { document: id, node: "n9" }), /node n9 does not exist/);
	await assert.rejects(mcp.call("get_outputs", { document: id, node: "n9", viewer: "tab-b" }), /no viewer connected/);
	await mcp.close();
	watcher.close();
});

test("reload components through MCP asks every tab on the Document and collects their answers", async () => {
	const id = await create();
	const watcher = await tab(id, "tab-a");
	await watcher.next("document");
	watcher.answerRequests(() => ({ loaded: ["number"], failures: {} }));
	const mcp = await agent();

	const { viewers } = (await mcp.call("reload_components", { document: id })).value;

	assert.deepEqual(viewers, [{ viewer: "tab-a", document: id, loaded: ["number"], failures: {} }]);
	await mcp.close();
	watcher.close();
});
