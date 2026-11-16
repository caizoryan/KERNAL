import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { evaluate } from "../core/evaluate.js";
import { componentFiles, componentName } from "../scripts/component-files.js";

const components = {};
for (const file of await componentFiles(new URL("../components", import.meta.url).pathname)) {
	components[componentName(file)] = await import(`../components/${file}`);
}

// A Variable used to carry whatever keys were wired into its writer. The converted Documents must
// evaluate as these did, so the old components stay here, and `legacy` turns a converted Document
// back into the shape they read.
const anyKeys = { inputs: "ANY", outputs: {}, transform: (inputs) => inputs };
const legacyComponents = {
	...components,
	"create-variable": { ...components["create-variable"], ...anyKeys },
	"read-variable": { ...components["read-variable"], ...anyKeys },
};

function legacy(document, port) {
	const copy = structuredClone(document);
	const variable = (id, component) => copy.nodes[id]?.component === component;
	for (const edge of Object.values(copy.edges)) {
		if (variable(edge.to.node, "create-variable")) edge.to.input = port;
		if (variable(edge.from.node, "read-variable")) edge.from.output = port;
	}
	return copy;
}

// Handles are closures; comparing what survives JSON keeps the values and drops them.
const plain = (value) => JSON.parse(JSON.stringify(value));

// Two converted Documents, kept as fixtures of their own (test/fixtures/).
const saved = async (name) => JSON.parse(await readFile(new URL(`./fixtures/${name}.json`, import.meta.url)));

for (const [name, port] of [
	["wilson-lockup-landscape", "colour"],
	["wilson-two-branch2", "value"],
]) {
	test(`${name} carries its Variables on value and evaluates as it did on their old ports`, async () => {
		const document = await saved(name);
		const edges = Object.values(document.edges);
		const writers = edges.filter((edge) => document.nodes[edge.to.node]?.component === "create-variable");
		const readers = edges.filter((edge) => document.nodes[edge.from.node]?.component === "read-variable");
		assert.ok(writers.length > 0);
		for (const edge of writers) assert.equal(edge.to.input, "value");
		for (const edge of readers) assert.equal(edge.from.output, "value");

		const results = evaluate(document, components);
		const before = evaluate(legacy(document, port), legacyComponents);
		for (const [id, node] of Object.entries(document.nodes)) {
			if (node.component.endsWith("-variable")) continue;
			assert.deepEqual(plain(results[id]), plain(before[id]), id);
		}
	});
}
