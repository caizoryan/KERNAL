import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../core/evaluate.js";
import * as grainBrush from "../components/grain-brush/grain-brush.js";

const defaults = Object.fromEntries(Object.entries(grainBrush.schema).map(([key, field]) => [key, field.default]));

test("a grain brush paints its strokes, or a wired d instead", () => {
	const strokes = [[{ x: 0, y: 0 }, { x: 100, y: 0 }]];
	assert.equal(grainBrush.brushPath({ ...defaults, smoothing: "lines" }, { ...defaults, strokes }), "M0 0 L100 0");
	assert.equal(grainBrush.brushPath({ ...defaults, d: "M5 5 L6 6" }, { ...defaults, strokes }), "M5 5 L6 6");
	assert.equal(grainBrush.brushPath(defaults, defaults), "");
});

test("a grain brush outputs its d but no marks where there is no WebGL", () => {
	const document = { nodes: { b: { component: "grain-brush", data: { strokes: [[{ x: 0, y: 0 }, { x: 10, y: 10 }]], smoothing: "lines" } } }, edges: {} };
	const { b } = evaluate(document, { "grain-brush": grainBrush });
	assert.equal(b.error, undefined);
	assert.equal(b.outputs.d, "M0 0 L10 10");
	assert.deepEqual(b.outputs.marks, []);
});

test("a grain brush's softness and grain are pixels at its resolution", () => {
	const pixels = grainBrush.uniforms({ ...defaults, softness: 20, grain: 2 }, { ...defaults, resolution: 2 });
	assert.deepEqual([pixels.uSoftness, pixels.uGrain], [40, 4]);
	for (const [name, value] of Object.entries(pixels)) assert.ok(Number.isFinite(value), name);
});
