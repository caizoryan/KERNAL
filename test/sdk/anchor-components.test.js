// The anchor SDK's public seams: component metadata, a connected graph, and Viewer resource cleanup.

import test from "node:test";
import assert from "node:assert/strict";
import "../../scripts/core-imports.js";
import { compileGraph, evaluateGraph } from "../../engine/index.js";
import { routeHandleEdits } from "../../engine/handles.js";
import { inputsOf } from "../../sdk/schema.js";
import { textureScale } from "../../sdk/shader.js";
import { createResources } from "../../app/resources.js";

test("schema ports derive from declared kinds, with explicit overrides, extras, and omissions", () => {
	assert.deepEqual(inputsOf({
		value: { kind: "slider", input: { kind: "number" } },
		window: { kind: "number", input: false },
		values: { kind: "number", collect: true },
	}, { marks: { kind: "marks", collect: true } }),
	{ value: { kind: "number" }, values: { kind: "number", collect: true }, marks: { kind: "marks", collect: true } });
});

test("all ten anchor components evaluate in one graph with inverse editing through Map", async () => {
	const names = ["number", "slider", "map", "rect", "circle", "text", "path", "group", "shader", "frame"];
	const components = Object.fromEntries(await Promise.all(names.map(async (name) => [`core/${name}`, await import(`../../components/core/${name}/${name}.js`)])));
	const nodes = Object.fromEntries(names.map((name) => [name, { component: `core/${name}`, data: {} }]));
	nodes.number.data.value = 0.5;
	const wires = [
		["number", "value", "map", "value", true], ["slider", "value", "circle", "radius", true],
		["map", "value", "rect", "width", true], ["rect", "marks", "group", "marks"], ["circle", "marks", "group", "marks"],
		["text", "marks", "group", "marks"], ["path", "marks", "group", "marks"], ["group", "marks", "shader", "marks"],
		["shader", "marks", "frame", "marks"],
	];
	const edges = Object.fromEntries(wires.map(([node, output, target, input, handles]) => [node, { from: { node, output }, to: { node: target, input }, ...(handles && { handles }) }]));
	const document = { nodes, edges };
	const compiled = compileGraph(document, components);
	const result = evaluateGraph(compiled, { document, components });
	assert.equal(result.outputs.rect.marks[0].width, 50);
	assert.equal(result.outputs.circle.marks[0].radius, 0.5);
	assert.deepEqual(result.outputs.frame.marks[0].marks.map(({ type }) => type), ["rect", "circle", "text", "path"]);
	assert.deepEqual(routeHandleEdits(result, document, { rectangle: { width: 78 }, rect: { width: 75 } }), { number: { value: 0.75 } });
});

test("Viewer resources are reused and disposed once on removal and version replacement", () => {
	const disposed = [];
	const fake = (id) => ({ id });
	const take = (resources, component, id) => resources.get("node", component, "canvas", () => fake(id), (value) => disposed.push(value.id));
	const resources = createResources({ onInvalidate() {} });
	const first = {};
	const second = {};
	assert.equal(take(resources, first, 1), take(resources, first, 2));
	assert.equal(take(resources, second, 3).id, 3);
	resources.finish({});
	resources.finish({});
	assert.deepEqual(disposed, [1, 3]);
	assert.equal(textureScale(4000, 4000, 4), 0.5);
	assert.equal(textureScale(10000, 100, 4, 2048), 0.2048);
});
