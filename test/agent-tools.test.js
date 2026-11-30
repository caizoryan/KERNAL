import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createAgentTools as createTools } from "../agent/tools.js";
import { readComponents } from "../scripts/component-files.js";
import { createMemoryDocuments } from "./support/memory-documents.js";

const componentsDir = fileURLToPath(new URL("../components", import.meta.url));
const createAgentTools = ({ documents, views, results }) => createTools({ documents, views, results, listComponents: () => readComponents(componentsDir) });

// A Viewer "watcher" is connected to the sketch Document and sees what the room broadcasts.
async function setup() {
	const broadcasts = [];
	const documents = createMemoryDocuments({
		send: (connection, message) => {
			if (connection === "watcher" && message.type === "transaction") broadcasts.push(["sketch", message.entry]);
		},
	});
	await documents.create("sketch");
	await documents.room("sketch").connect("watcher", { viewer: "watcher" });
	const views = {
		get: documents.views.get,
		all: documents.views.all,
		// A Viewer reports its view state through its own connection to the room.
		async set(name, viewer, view) {
			await documents.room(name).connect(`conn-${viewer}`, { viewer });
			await documents.room(name).receive(`conn-${viewer}`, { type: "view", view });
		},
	};
	const tools = createAgentTools({ documents, views });
	return { documents, views, tools, broadcasts };
}

test("an agent reads a Document by name", async () => {
	const { tools } = await setup();
	assert.deepEqual(await tools.getDocument("sketch"), { nodes: {}, edges: {}, variables: {}, functions: {} });
});

test("an agent's transaction is authored as the agent and broadcast to every viewer", async () => {
	const { tools, documents, broadcasts } = await setup();

	const entry = await tools.applyTransaction("sketch", {
		name: "add number",
		operations: [{ type: "insert", path: ["nodes", "n1"], value: { component: "number", x: 0, y: 0, data: { value: 3 } } }],
	});

	assert.equal(entry.author, "agent");
	assert.equal((await documents.read("sketch")).nodes.n1.data.value, 3);
	assert.deepEqual(broadcasts, [["sketch", entry]]);
});

test("an agent undoes the latest edit and reads the recent Log with authors", async () => {
	const { tools, documents, broadcasts } = await setup();
	await documents.apply("sketch", {
		name: "add number",
		author: "tab-1",
		operations: [{ type: "insert", path: ["nodes", "n1"], value: { component: "number", x: 0, y: 0, data: {} } }],
	});
	await tools.applyTransaction("sketch", {
		name: "move n1",
		author: "agent-claude",
		operations: [{ type: "set", path: ["nodes", "n1", "x"], value: 50 }],
	});

	const undone = await tools.undo("sketch");

	assert.equal((await tools.getDocument("sketch")).nodes.n1.x, 0);
	assert.equal(broadcasts.at(-1)[1], undone);
	assert.deepEqual(
		(await tools.getLog("sketch")).map((entry) => [entry.position, entry.name, entry.author]),
		[
			[1, "add number", "tab-1"],
			[2, "move n1", "agent-claude"],
			[3, "undo move n1", "agent"],
		]
	);
	assert.deepEqual(
		(await tools.getLog("sketch", { limit: 1 })).map((entry) => entry.position),
		[3]
	);
});

test("get_log reports positions in the merged Log, not positions from the authors' original copies", async () => {
	const entries = [{ position: 1 }, { position: 2 }, { position: 2 }];
	const tools = createAgentTools({ documents: { log: async () => entries } });
	assert.deepEqual(await tools.getLog("merged", { limit: 2 }), [{ position: 2 }, { position: 3 }]);
	assert.equal(entries[2].position, 2);
});

test("an agent reads one viewer's view state, or every viewer's", async () => {
	const { tools, views } = await setup();
	await views.set("sketch", "tab-1", { pan: { x: 10, y: 20 }, zoom: 2, selection: ["n1"], panels: {} });

	assert.deepEqual(await tools.getViewState("sketch", { viewer: "tab-1" }), {
		pan: { x: 10, y: 20 },
		zoom: 2,
		selection: ["n1"],
		panels: {},
	});
	assert.deepEqual(Object.keys(await tools.getViewState("sketch")), ["tab-1"]);
	assert.equal(await tools.getViewState("sketch", { viewer: "tab-2" }), null);
});

test("an agent lists the available components with their schemas, inputs and outputs", async () => {
	const { tools } = await setup();
	const { components } = await tools.listComponents("sketch");
	const number = components.find((component) => component.id === "number");

	assert.deepEqual(number, {
		id: "number",
		schema: { value: { kind: "number", default: 1 } },
		inputs: { value: { kind: "number" } },
		outputs: { value: { kind: "number" } },
	});
	assert.ok(components.some((component) => component.id === "circle"));
});

test("an agent can apply one of the Board's edits by name instead of writing operations", async () => {
	const { tools, documents } = await setup();
	await documents.apply("sketch", {
		name: "setup",
		author: "tab-1",
		operations: [
			{ type: "insert", path: ["nodes", "a"], value: { component: "number", x: 0, y: 0, data: {} } },
			{ type: "insert", path: ["nodes", "b"], value: { component: "circle", x: 0, y: 0, data: {} } },
			{ type: "insert", path: ["edges", "e"], value: { from: { node: "a", output: "value" }, to: { node: "b", input: "radius" } } },
		],
	});

	const entry = await tools.applyTransaction("sketch", { edit: "removeNodes", args: [["a"]] });

	assert.equal(entry.name, "delete nodes");
	assert.deepEqual(await tools.getDocument("sketch"), {
		nodes: { b: { component: "circle", x: 0, y: 0, data: {} } },
		edges: {},
		variables: {},
		functions: {},
	});
	await assert.rejects(tools.applyTransaction("sketch", { edit: "pasteNodes", args: [] }), /unknown edit/);
});

test("an agent cannot author as a browser tab", async () => {
	const { tools, broadcasts } = await setup();
	await assert.rejects(tools.applyTransaction("sketch", { name: "sneaky", author: "tab-1234", operations: [] }), /tab-/);
	assert.deepEqual(broadcasts, []);
});

test("an agent lists Documents and connected viewers, marking the active browser", async () => {
	const { documents, views } = await setup();
	const results = {
		viewers: () => [
			{ document: "sketch", viewer: "headless-1", headless: true, lastActive: 3 },
			{ document: "sketch", viewer: "tab-a", headless: false, lastActive: 2 },
			{ document: "other", viewer: "tab-b", headless: false, lastActive: 1 },
		],
	};
	await views.set("sketch", "tab-a", { selection: ["n1"] });
	const tools = createAgentTools({ documents, views, results });

	assert.deepEqual(await tools.listDocuments(), await documents.list());
	const all = await tools.listViewers();
	assert.deepEqual(all.map((v) => [v.viewer, v.active]), [["headless-1", false], ["tab-a", true], ["tab-b", false]]);
	assert.deepEqual(all[1].view, { selection: ["n1"] });
	assert.deepEqual((await tools.listViewers({ document: "other" })).map((v) => v.viewer), ["tab-b"]);
});

test("an agent's container edits get the loaded components injected", async () => {
	const components = { group: { container: "marks", inputs: { marks: {} }, outputs: { out: {} } }, rect: { inputs: {}, outputs: { out: {} } } };
	const { documents, views } = await setup();
	await documents.apply("sketch", {
		name: "seed",
		author: "tab-1",
		operations: [
			{ type: "insert", path: ["nodes", "g"], value: { component: "group", x: 0, y: 0, data: {} } },
			{ type: "insert", path: ["nodes", "r"], value: { component: "rect", x: 5, y: 5, data: {} } },
		],
	});
	const tools = createTools({ documents, views, listComponents: async () => ({ components }) });
	await tools.applyTransaction("sketch", { edit: "addToContainer", args: [["r"], "g"] });
	assert.equal((await documents.read("sketch")).nodes.r.container, "g");
	await tools.applyTransaction("sketch", { edit: "moveNodes", args: [["g"], 10, 0] });
	assert.equal((await documents.read("sketch")).nodes.r.x, 15);
	await tools.applyTransaction("sketch", { edit: "removeFromContainer", args: [["r"]] });
	assert.equal((await documents.read("sketch")).nodes.r.container, undefined);
});

test("container edits work with the Worker's catalog, a list of components by name", async () => {
	const components = [
		{ id: "core/group", container: "marks", schema: {}, inputs: { marks: { kind: "marks", collect: true } }, outputs: { marks: { kind: "marks" } } },
		{ id: "core/rect", schema: {}, inputs: {}, outputs: { marks: { kind: "marks" } } },
	];
	const { documents, views } = await setup();
	await documents.apply("sketch", {
		name: "seed",
		author: "tab-1",
		operations: [
			{ type: "insert", path: ["nodes", "g"], value: { component: "core/group", x: 0, y: 0, data: {} } },
			{ type: "insert", path: ["nodes", "r"], value: { component: "core/rect", x: 5, y: 5, data: {} } },
		],
	});
	const tools = createTools({ documents, views, listComponents: async () => ({ components }) });
	await tools.applyTransaction("sketch", { edit: "addToContainer", args: [["r"], "g"] });
	const after = await documents.read("sketch");
	assert.equal(after.nodes.r.container, "g");
	assert.ok(Object.values(after.edges).some((edge) => edge.from.node === "r" && edge.to.node === "g" && edge.to.input === "marks"), "r's marks are wired into g");
});
