import { test } from "node:test";
import assert from "node:assert/strict";
import * as tinyStroke from "../components/tiny-stroke/tiny-stroke.js";
import * as foldTyper from "../components/fold-typer.js";
import { evaluate } from "../core/evaluate.js";
import { deepFreeze } from "./support/freeze.js";

const components = { "tiny-stroke": tinyStroke, "fold-typer": foldTyper };
const big = (n) => Array.from({ length: n }, (_, i) => ({ points: Array.from({ length: 50 }, (_, j) => [i + j, j]), stroke: "#111111", strokeWeight: 4 }));

test("x/y-only updates move the marks and hand the same strokes array on, uncloned", () => {
	const strokes = deepFreeze(big(200));
	const a = tinyStroke.transform({ x: 0, y: 0, strokes }, { size: 480 });
	const b = tinyStroke.transform({ x: 10, y: 20, strokes }, { size: 480 });
	assert.equal(a.strokes, strokes);
	assert.equal(b.strokes, strokes);
	assert.deepEqual(b.marks[1].points[0], { x: 11, y: 20 });
	assert.deepEqual(a.marks[1].points[0], { x: 1, y: 0 });
});

test("frozen own-data and wired strokes evaluate and flow downstream without mutation", () => {
	const strokes = [{ points: [[1, 2], [3, 4]], stroke: "#f00", strokeWeight: 2 }, { points: [[5, 6]], stroke: "#0f0", strokeWeight: 3 }];
	const document = deepFreeze({
		nodes: {
			a: { component: "tiny-stroke", data: { strokes } },
			b: { component: "tiny-stroke", data: { x: 5 } },
			c: { component: "fold-typer", data: {} },
		},
		edges: {
			e1: { from: { node: "a", output: "strokes" }, to: { node: "b", input: "strokes" } },
			e2: { from: { node: "a", output: "strokes" }, to: { node: "c", input: "letter" } },
		},
		ties: {},
	});
	const before = structuredClone(document);
	const results = evaluate(document, components);
	assert.equal(results.a.error, undefined);
	assert.equal(results.b.error, undefined);
	assert.equal(results.a.outputs.strokes, document.nodes.a.data.strokes);
	assert.equal(results.b.outputs.strokes, results.a.outputs.strokes);
	assert.equal(results.b.outputs.marks.length, 2);
	assert.deepEqual(results.b.outputs.marks[0].points[0], { x: 6, y: 2 });
	assert.deepEqual(document, before);
});

test("invalid input still gives empty output; a single point is a dot", () => {
	const out = tinyStroke.transform({ strokes: "nope" }, { size: 480 });
	assert.deepEqual(out.marks, []);
	assert.deepEqual(out.strokes, []);
	const dot = tinyStroke.transform({ strokes: deepFreeze([{ points: [[2, 3]], stroke: "#000", strokeWeight: 5 }]) }, { size: 480 });
	assert.equal(dot.marks[0].points.length, 2);
});
