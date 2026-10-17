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
