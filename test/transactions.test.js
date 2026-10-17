import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDocumentService } from "../server/document-service.js";

async function serviceWith(document) {
	const dir = await mkdtemp(join(tmpdir(), "documents-"));
	await mkdir(join(dir, "sketch"));
	await writeFile(join(dir, "sketch", "document.json"), JSON.stringify({ logPosition: 0, document }));
	const service = createDocumentService({ dir });
	await service.open("sketch");
	return { service, dir };
}

const twoNodes = () => ({
	nodes: {
		a: { component: "number", x: 0, y: 0, data: { value: 1 } },
		b: { component: "number", x: 100, y: 0, data: { value: 2 } },
	},
	edges: { e1: { from: { node: "a", output: "value" }, to: { node: "b", input: "value" } } },
	variables: {},
	functions: {},
});

const set = (path, value) => ({ type: "set", path, value });

test("a transaction with a failing operation changes nothing and is not logged", async () => {
	const { service, dir } = await serviceWith(twoNodes());

	await assert.rejects(
		service.apply("sketch", {
			name: "bad move",
			author: "tab-1",
			operations: [set(["nodes", "a", "x"], 50), set(["nodes", "missing", "x"], 50)],
		})
	);

	assert.deepEqual(await service.read("sketch"), twoNodes());
	assert.deepEqual(await service.log("sketch"), []);
	await assert.rejects(readFile(join(dir, "sketch", "log.jsonl"), "utf8"), { code: "ENOENT" });
});

test("undo appends the inverse of the latest not-yet-undone transaction, whoever authored it", async () => {
	const { service } = await serviceWith(twoNodes());
	await service.apply("sketch", { name: "set a", author: "tab-1", operations: [set(["nodes", "a", "data", "value"], 10)] });
	await service.apply("sketch", { name: "set b", author: "agent", operations: [set(["nodes", "b", "data", "value"], 20)] });

	await service.undo("sketch", "tab-1");
	assert.equal((await service.read("sketch")).nodes.b.data.value, 2);
	assert.equal((await service.read("sketch")).nodes.a.data.value, 10);

	await service.undo("sketch", "tab-1");
	assert.deepEqual(await service.read("sketch"), twoNodes());

	const log = await service.log("sketch");
	assert.deepEqual(
		log.map((entry) => [entry.position, entry.name, entry.author]),
		[
			[1, "set a", "tab-1"],
			[2, "set b", "agent"],
			[3, "undo set b", "tab-1"],
			[4, "undo set a", "tab-1"],
		]
	);
	assert.deepEqual(log[2].operations, [set(["nodes", "b", "data", "value"], 2)]);
});

test("a delete-with-edges (multi-remove) undoes back to the exact prior Document", async () => {
	const document = twoNodes();
	document.nodes.a.data.points = [{ x: 1 }, { x: 2 }, { x: 3 }];
	const { service } = await serviceWith(document);

	await service.apply("sketch", {
		name: "delete nodes",
		author: "tab-1",
		operations: [
			{ type: "remove", path: ["nodes", "a", "data", "points", 0] },
			{ type: "remove", path: ["nodes", "a", "data", "points", 0] },
			{ type: "insert", path: ["nodes", "a", "data", "points", 1], value: { x: 9 } },
			{ type: "remove", path: ["edges", "e1"] },
			{ type: "remove", path: ["nodes", "b"] },
			{ type: "insert", path: ["nodes", "c"], value: { component: "number", x: 0, y: 0, data: {} } },
		],
	});
	assert.deepEqual(Object.keys((await service.read("sketch")).nodes), ["a", "c"]);
	assert.deepEqual((await service.read("sketch")).nodes.a.data.points, [{ x: 3 }, { x: 9 }]);

	await service.undo("sketch", "tab-1");

	assert.deepEqual(await service.read("sketch"), document);
});

test("undo and redo keep working after a restart", async () => {
	const { service, dir } = await serviceWith(twoNodes());
	await service.apply("sketch", { name: "set a", author: "tab-1", operations: [set(["nodes", "a", "data", "value"], 10)] });
	await service.apply("sketch", { name: "set b", author: "tab-1", operations: [set(["nodes", "b", "data", "value"], 20)] });
	await service.undo("sketch", "tab-1");
	service.close();

	const restarted = createDocumentService({ dir });
	await restarted.redo("sketch", "tab-1");
	assert.equal((await restarted.read("sketch")).nodes.b.data.value, 20);
	await restarted.undo("sketch", "tab-1");
	await restarted.undo("sketch", "tab-1");
	assert.deepEqual(await restarted.read("sketch"), twoNodes());
	restarted.close();
});

test("redo reapplies the latest undone transaction, and a new edit ends the redo chain", async () => {
	const { service } = await serviceWith(twoNodes());
	await service.apply("sketch", { name: "set a", author: "tab-1", operations: [set(["nodes", "a", "data", "value"], 10)] });
	await service.apply("sketch", { name: "set b", author: "tab-1", operations: [set(["nodes", "b", "data", "value"], 20)] });
	await service.undo("sketch", "tab-1");
	await service.undo("sketch", "tab-1");

	await service.redo("sketch", "tab-1");
	assert.equal((await service.read("sketch")).nodes.a.data.value, 10);
	assert.equal((await service.read("sketch")).nodes.b.data.value, 2);

	await service.undo("sketch", "tab-1");
	assert.deepEqual(await service.read("sketch"), twoNodes());

	await service.redo("sketch", "tab-1");
	await service.redo("sketch", "tab-1");
	assert.equal((await service.read("sketch")).nodes.b.data.value, 20);
	await assert.rejects(service.redo("sketch", "tab-1"), /nothing to redo/);

	await service.undo("sketch", "tab-1");
	await service.apply("sketch", { name: "move a", author: "tab-1", operations: [set(["nodes", "a", "x"], 5)] });
	await assert.rejects(service.redo("sketch", "tab-1"), /nothing to redo/);
	assert.deepEqual(
		(await service.log("sketch")).map((entry) => entry.name),
		["set a", "set b", "undo set b", "undo set a", "redo set a", "undo set a", "redo set a", "redo set b", "undo set b", "move a"]
	);
});

test("resizing a node saves its bounds as one transaction and undo restores automatic sizing", async () => {
	const { resizeNode } = await import("../core/edits.js");
	const before = twoNodes();
	const { service } = await serviceWith(before);
	try {
		await service.apply("sketch", { ...resizeNode(before, "a", { x: -20, y: -10, width: 320, height: 240 }), author: "tab-1" });
		assert.deepEqual((await service.read("sketch")).nodes.a, {
			component: "number",
			x: -20,
			y: -10,
			width: 320,
			height: 240,
			data: { value: 1 },
		});
		assert.equal((await service.log("sketch")).length, 1);
		await service.undo("sketch", "tab-1");
		assert.deepEqual(await service.read("sketch"), before);
		await service.redo("sketch", "tab-1");
		const next = await service.read("sketch");
		await service.apply("sketch", { ...resizeNode(next, "a", { width: 400, height: 280 }), author: "tab-1" });
		assert.deepEqual((await service.read("sketch")).nodes.a, {
			component: "number",
			x: -20,
			y: -10,
			width: 400,
			height: 280,
			data: { value: 1 },
		});
	} finally {
		service.close();
	}
});
