// The agent tools over a Library: the file commands, and reloading components for a Document as an
// undoable Transaction. The Document service and Library are real; only the viewers are a stub.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDocumentService } from "../server/document-service.js";
import { createAgentTools } from "../agent/tools.js";
import { createMcpServer } from "../agent/mcp-server.js";
import { createLibrary } from "../library/library.js";
import { createVersionStore } from "../library/version-store.js";
import { createMemoryBlobs } from "../library/memory-blobs.js";

async function setup({ withLibrary = true, viewers = true } = {}) {
	const documents = createDocumentService({ dir: await mkdtemp(join(tmpdir(), "documents-")), send: () => {} });
	await documents.create("sketch");
	const versions = createVersionStore({ blobs: createMemoryBlobs() });
	const latest = await versions.publishCore({ add: { "add/add.js": "A" } });
	const library = createLibrary({ account: "aaryan", storage: createMemoryBlobs(), versions, core: async () => latest });
	const reloaded = [];
	const results = {
		async reloadComponents(name) {
			if (!viewers) throw Object.assign(new Error("no viewer connected"), { code: "VIEWER_UNAVAILABLE" });
			reloaded.push(name);
			return { viewers: [{ viewer: "tab-1" }] };
		},
	};
	const tools = createAgentTools({
		documents,
		views: { get: () => null, all: () => ({}) },
		results,
		listComponents: async () => ({ components: [], failures: {} }),
		library: withLibrary ? library : undefined,
	});
	return { tools, documents, library, reloaded };
}

const place = (id, component) => ({ name: `add ${id}`, operations: [{ type: "insert", path: ["nodes", id], value: { component, x: 0, y: 0, data: {} } }] });

test("an agent uses the file commands over the Library", async () => {
	const { tools } = await setup();
	await tools.writeFile("aaryan/ribbon/ribbon.js", "R");
	await tools.makeFolder("aaryan/ribbon/lib");
	await tools.copyFile("aaryan/ribbon/ribbon.js", "aaryan/ribbon/lib/copy.js");
	await tools.moveFile("aaryan/ribbon/lib/copy.js", "aaryan/ribbon/lib/moved.js");
	assert.equal(await tools.readFile("aaryan/ribbon/lib/moved.js"), "R");
	assert.deepEqual((await tools.listFiles("aaryan/ribbon")).map((entry) => entry.path), ["aaryan/ribbon/lib", "aaryan/ribbon/ribbon.js"]);
	assert.deepEqual(await tools.findFiles("moved"), ["aaryan/ribbon/lib/moved.js"]);
	await tools.removeFile("aaryan/ribbon/lib");
	assert.deepEqual(await tools.findFiles("*.js", { path: "aaryan" }), ["aaryan/ribbon/ribbon.js"]);
	await assert.rejects(tools.writeFile("core/add/add.js", "x"), /read-only/);
});

test("an agent writes a new component and reloads: the Document holds one new version, as one undoable Transaction", async () => {
	const { tools, documents, library, reloaded } = await setup();
	await tools.writeFile("aaryan/ribbon/ribbon.js", "ONE");
	await tools.applyTransaction("sketch", place("n1", "aaryan/ribbon"));

	const first = await tools.reloadComponents("sketch");
	const held = (await documents.read("sketch")).components["aaryan/ribbon"];
	assert.deepEqual(first, { viewers: [{ viewer: "tab-1" }], updated: { "aaryan/ribbon": held }, made: ["aaryan/ribbon"], skipped: [] });
	assert.deepEqual(reloaded, ["sketch"]);

	await tools.writeFile("aaryan/ribbon/ribbon.js", "TWO");
	await tools.writeFile("aaryan/ribbon/ribbon.js", "THREE");
	await tools.reloadComponents("sketch");
	const second = (await documents.read("sketch")).components["aaryan/ribbon"];
	assert.notEqual(second, held);
	assert.deepEqual((await library.versions("aaryan/ribbon")).map((v) => v.id), [held, second], "two writes, one version");

	const log = await tools.getLog("sketch");
	assert.equal(log.at(-1).name, "reload components");
	assert.equal(log.at(-1).author, "agent");
	await tools.undo("sketch");
	assert.equal((await documents.read("sketch")).components["aaryan/ribbon"], held);
});

test("reloading with nothing to change makes no Transaction", async () => {
	const { tools, documents } = await setup();
	await tools.writeFile("aaryan/ribbon/ribbon.js", "ONE");
	await tools.applyTransaction("sketch", place("n1", "aaryan/ribbon"));
	await tools.reloadComponents("sketch");
	const before = (await documents.log("sketch")).length;
	const result = await tools.reloadComponents("sketch");
	assert.deepEqual(result.updated, {});
	assert.equal((await documents.log("sketch")).length, before);
});

test("the Document is still updated when no viewer is connected", async () => {
	const { tools, documents } = await setup({ viewers: false });
	await tools.writeFile("aaryan/ribbon/ribbon.js", "ONE");
	await tools.applyTransaction("sketch", place("n1", "aaryan/ribbon"));
	const result = await tools.reloadComponents("sketch");
	assert.deepEqual(result.viewers, []);
	assert.ok((await documents.read("sketch")).components["aaryan/ribbon"]);
});

test("without a Library (the Node server) reloading components only reloads viewers and the file commands are not offered", async () => {
	const { tools, reloaded } = await setup({ withLibrary: false });
	assert.deepEqual(await tools.reloadComponents("sketch"), { viewers: [{ viewer: "tab-1" }] });
	assert.deepEqual(reloaded, ["sketch"]);
	assert.equal(tools.writeFile, undefined);
	const listed = async (tools) => {
		const server = createMcpServer(tools);
		const handler = server._requestHandlers.get("tools/list");
		return (await handler({ method: "tools/list" }, {})).tools.map((tool) => tool.name);
	};
	assert.ok(!(await listed(tools)).includes("write_file"));
	const withLibrary = await setup();
	const names = await listed(withLibrary.tools);
	for (const name of ["list_files", "find_files", "read_file", "write_file", "make_folder", "copy_file", "move_file", "remove_file"]) assert.ok(names.includes(name), name);
});
