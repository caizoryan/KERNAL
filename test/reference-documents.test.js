// Seam 1, reference documents: each migrated Document, evaluated at time 0, must give every
// Frame the marks the old app drew there (captured once by migration/capture.js).
// A reference document stays pending until the ticket that ports its components lands.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { evaluate } from "../core/evaluate.js";
import { createDocumentService } from "../server/document-service.js";
import { KEPT } from "../migration/kept.js";
import { oldMarks, comparable } from "../migration/old-marks.js";

const PENDING = {
	test: "ported by ticket 09",
	"ghost-new": "ported by ticket 10",
	"ghost-quads": "ported by ticket 11",
	"ghost-booklet-tests": "ported by ticket 11",
	"invasive-quick-print": "ported by ticket 12",
	"fold-iteration-1": "ported by ticket 13",
	"fold-iteration-2": "ported by ticket 13",
};

const dir = fileURLToPath(new URL("../reference/", import.meta.url));
const references = createDocumentService({ dir });
const names = await references.list();
references.close();

test("every kept old document is a reference document: a Document the server opens, with its old marks beside it", async () => {
	assert.deepEqual(names, [...KEPT].sort());
	const service = createDocumentService({ dir });
	for (const name of names) {
		const document = await service.read(name);
		assert.ok(Object.keys(document.nodes).length > 0, `${name} has nodes`);
		const captured = JSON.parse(await readFile(`${dir}${name}/old-marks.json`, "utf8"));
		for (const frame of Object.keys(captured.frames)) assert.equal(document.nodes[frame]?.component, "frame", `${name}: ${frame} is a Frame`);
	}
	service.close();
});

for (const name of names) {
	test(`reference document ${name}: every Frame draws the old marks`, { todo: PENDING[name] }, async () => {
		const service = createDocumentService({ dir });
		const document = await service.read(name);
		service.close();
		const captured = JSON.parse(await readFile(`${dir}${name}/old-marks.json`, "utf8"));
		const { components, failures } = await loadComponents();

		const results = evaluate(document, components, { time: 0, failures });

		for (const [frame, old] of Object.entries(captured.frames)) {
			assert.deepEqual(comparable(results[frame]?.outputs?.marks ?? []), oldMarks(old), `${name}: Frame ${frame}`);
		}
	});
}

// Every component file, as the browser loads them; a file that fails to load errors its nodes.
async function loadComponents() {
	const folder = new URL("../components/", import.meta.url);
	const files = (await readdir(folder)).filter((file) => file.endsWith(".js"));
	const components = {};
	const failures = {};
	for (const file of files) {
		try {
			const component = await import(new URL(file, folder));
			components[component.id] = component;
		} catch (error) {
			failures[file.replace(/\.js$/, "")] = `${file} failed to load: ${error.message}`;
		}
	}
	return { components, failures };
}
