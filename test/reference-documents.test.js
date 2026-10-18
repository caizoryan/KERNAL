// Seam 1, reference documents: each migrated Document, evaluated at time 0, must give every
// Frame the marks the old app drew there (captured once by migration/capture.js).
// Coordinate comparisons allow sub-nanopoint browser/Node trigonometric rounding differences.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { componentFiles, componentName } from "../server/component-files.js";
import { fileURLToPath } from "node:url";
import { evaluate } from "../core/evaluate.js";
import { createDocumentService } from "../server/document-service.js";
import { KEPT } from "../migration/kept.js";
import { oldMarks, comparable } from "../migration/old-marks.js";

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
		for (const frame of Object.keys(captured.frames))
			assert.equal(document.nodes[frame]?.component, "frame", `${name}: ${frame} is a Frame`);
	}
	service.close();
});

for (const name of names) {
	test(`reference document ${name}: every Frame draws the old marks`, async () => {
		const service = createDocumentService({ dir });
		const document = await service.read(name);
		service.close();
		const captured = JSON.parse(await readFile(`${dir}${name}/old-marks.json`, "utf8"));
		const { components, failures } = await loadComponents();

		const results = evaluate(document, components, { time: 0, failures });

		for (const [frame, old] of Object.entries(captured.frames)) {
			assertMarksEqual(comparable(results[frame]?.outputs?.marks ?? []), oldMarks(old), `${name}: Frame ${frame}`);
		}
	});
}

// Every component file, as the browser loads them; a file that fails to load errors its nodes.
async function loadComponents() {
	const folder = new URL("../components/", import.meta.url);
	const files = await componentFiles(fileURLToPath(folder));
	const components = {};
	const failures = {};
	for (const file of files) {
		try {
			const component = await import(new URL(file, folder));
			components[component.id] = component;
		} catch (error) {
			failures[componentName(file)] = `${file} failed to load: ${error.message}`;
		}
	}
	return { components, failures };
}

function assertMarksEqual(actual, expected, path) {
	if (typeof actual === "number" && typeof expected === "number") {
		assert.ok(Math.abs(actual - expected) <= 1e-9, `${path}: ${actual} != ${expected}`);
	} else if (actual !== null && expected !== null && typeof actual === "object" && typeof expected === "object") {
		assert.equal(Array.isArray(actual), Array.isArray(expected), path);
		assert.deepEqual(Object.keys(actual).sort(), Object.keys(expected).sort(), path);
		for (const key of Object.keys(expected)) assertMarksEqual(actual[key], expected[key], `${path}.${key}`);
	} else assert.deepEqual(actual, expected, path);
}
