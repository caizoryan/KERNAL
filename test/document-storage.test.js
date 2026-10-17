// Seam 2: durable storage and many Documents (ADR 0007).

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDocumentService } from "../server/document-service.js";

const setValue = (value) => ({
	name: "set value",
	author: "tab-1",
	operations: [{ type: "set", path: ["nodes", "n1", "data", "value"], value }],
});

const addNumber = {
	name: "add node",
	author: "tab-1",
	operations: [{ type: "insert", path: ["nodes", "n1"], value: { component: "number", x: 0, y: 0, data: { value: 1 } } }],
};

async function freshService(options = {}) {
	const dir = await mkdtemp(join(tmpdir(), "documents-"));
	return { dir, service: createDocumentService({ dir, ...options }) };
}

test("after a restart a Document equals its state before, including entries after the last snapshot", async () => {
	const { dir, service } = await freshService();
	await service.create("sketch");
	await service.apply("sketch", addNumber);
	await service.apply("sketch", setValue(2));
	await service.snapshot("sketch");
	await service.apply("sketch", setValue(3));
	const before = { document: await service.read("sketch"), log: await service.log("sketch") };
	service.close();

	const restarted = createDocumentService({ dir });
	assert.deepEqual(await restarted.read("sketch"), before.document);
	assert.deepEqual(await restarted.log("sketch"), before.log);
	assert.equal((await restarted.read("sketch")).nodes.n1.data.value, 3);

	const next = await restarted.apply("sketch", setValue(4));
	assert.equal(next.position, 4);
	restarted.close();
});

test("the snapshot is written on an interval and records the last log position it includes", async () => {
	const { dir, service } = await freshService({ snapshotInterval: 20 });
	await service.create("sketch");
	await service.apply("sketch", addNumber);
	await service.apply("sketch", setValue(7));

	await new Promise((resolve) => setTimeout(resolve, 80));
	service.close();

	const snapshot = JSON.parse(await readFile(join(dir, "sketch", "document.json"), "utf8"));
	assert.equal(snapshot.logPosition, 2);
	assert.equal(snapshot.document.nodes.n1.data.value, 7);
});

test("Documents can be created and listed, and creating an existing name fails", async () => {
	const { service } = await freshService();
	await service.create("beta");
	await service.create("alpha");

	assert.deepEqual(await service.list(), ["alpha", "beta"]);
	assert.deepEqual(await service.read("alpha"), { nodes: {}, edges: {}, variables: {}, functions: {} });
	await assert.rejects(service.create("alpha"));
	service.close();
});

test("transactions on one Document never reach another", async () => {
	const { dir, service } = await freshService();
	await service.create("one");
	await service.create("two");
	await service.apply("one", addNumber);

	assert.deepEqual((await service.read("two")).nodes, {});
	assert.deepEqual(await service.log("two"), []);
	service.close();

	const restarted = createDocumentService({ dir });
	assert.deepEqual((await restarted.read("two")).nodes, {});
	assert.deepEqual(Object.keys((await restarted.read("one")).nodes), ["n1"]);
	restarted.close();
});

test("names that would escape the documents folder are rejected", async () => {
	const { service } = await freshService();
	for (const name of ["..", "../outside", "a/b", "/etc", "..\\outside", ".hidden", ""]) {
		await assert.rejects(service.create(name), /invalid Document name/, `create ${JSON.stringify(name)}`);
		await assert.rejects(service.open(name), /invalid Document name/, `open ${JSON.stringify(name)}`);
	}
	assert.deepEqual(await service.list(), []);
	service.close();
});
