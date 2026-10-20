import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDocumentService } from "../server/document-service.js";

test("applying a transaction updates the Document and appends it to the Log", async () => {
	const dir = await mkdtemp(join(tmpdir(), "documents-"));
	await mkdir(join(dir, "sketch"));
	await writeFile(
		join(dir, "sketch", "document.json"),
		JSON.stringify({
			logPosition: 0,
			document: {
				nodes: { n1: { component: "number", x: 0, y: 0, data: { value: 1 } } },
				edges: {},
				variables: {},
				functions: {},
			},
		}),
	);
	const service = createDocumentService({ dir });

	await service.open("sketch");
	await service.apply("sketch", {
		name: "set value",
		author: "tab-1",
		operations: [{ type: "set", path: ["nodes", "n1", "data", "value"], value: 42 }],
	});

	assert.equal((await service.read("sketch")).nodes.n1.data.value, 42);
	assert.deepEqual(
		(await service.log("sketch")).map((entry) => [entry.position, entry.name, entry.author]),
		[[1, "set value", "tab-1"]],
	);
	const logLines = (await readFile(join(dir, "sketch", "log.jsonl"), "utf8")).trim().split("\n");
	assert.equal(logLines.length, 1);
	assert.equal(JSON.parse(logLines[0]).name, "set value");
});

test("a Document's preview image is saved, replaced and read back, and only as a PNG", async () => {
	const dir = await mkdtemp(join(tmpdir(), "documents-"));
	const service = createDocumentService({ dir });
	await service.create("sketch");
	assert.equal(await service.readPreview("sketch"), null);
	const png = (byte) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from([byte])]);
	await service.savePreview("sketch", png(1));
	await service.savePreview("sketch", png(2));
	assert.deepEqual(await service.readPreview("sketch"), png(2));
	await assert.rejects(service.savePreview("sketch", Buffer.from("not a png")), /PNG/);
	await assert.rejects(service.savePreview("missing", png(1)), /no Document/);
	await assert.rejects(service.savePreview("../escape", png(1)), /invalid Document name/);
	service.close();
});

test("a Document's dates: created with its folder, updated by its latest write", async () => {
	const dir = await mkdtemp(join(tmpdir(), "documents-"));
	const service = createDocumentService({ dir });
	await service.create("sketch");
	const first = await service.dates("sketch");
	assert.ok(!Number.isNaN(Date.parse(first.created)) && first.updated >= first.created);
	await new Promise((resolve) => setTimeout(resolve, 20));
	await service.apply("sketch", { name: "add", author: "tab-1", operations: [{ type: "insert", path: ["nodes", "a"], value: { component: "number", x: 0, y: 0, data: {} } }] });
	const after = await service.dates("sketch");
	assert.equal(after.created, first.created);
	assert.ok(after.updated > first.updated, "a transaction moves the updated date on");
	service.close();
});
