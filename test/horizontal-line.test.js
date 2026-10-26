import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../core/evaluate.js";
import * as horizontalLine from "../components/horizontal-line.js";

const graph = (data) => ({
	nodes: { line: { component: "horizontal-line", x: 0, y: 0, data } },
	edges: {},
	variables: {},
	functions: {},
});

const marksFor = (data) => evaluate(graph(data), { "horizontal-line": horizontalLine }).line.outputs.marks;

test("a horizontal line remains a line when taper is zero", () => {
	assert.deepEqual(marksFor({ x: 10, y: 20, length: 100, stroke: "red", strokeWeight: 10 }), [
		{
			type: "line",
			points: [
				{ x: 10, y: 20 },
				{ x: 110, y: 20 },
			],
			stroke: "red",
			strokeWeight: 10,
		},
	]);
});

test("a horizontal line tapers equally toward both ends by a percentage", () => {
	assert.deepEqual(marksFor({ x: 10, y: 20, length: 100, stroke: "red", strokeWeight: 10, taper: 50 }), [
		{
			type: "polygon",
			points: [
				{ x: 10, y: 17.5 },
				{ x: 60, y: 15 },
				{ x: 110, y: 17.5 },
				{ x: 110, y: 22.5 },
				{ x: 60, y: 25 },
				{ x: 10, y: 22.5 },
			],
			fill: "red",
			stroke: null,
		},
	]);
});
