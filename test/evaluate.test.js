import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../core/evaluate.js";
import * as number from "../components/number.js";
import * as circle from "../components/circle.js";
import * as frame from "../components/frame.js";

const components = { number, circle, frame };

test("a number feeding a circle's radius reaches the Frame as a circle mark in points", () => {
	const document = {
		nodes: {
			r: { component: "number", x: 0, y: 0, data: { value: 30 } },
			c: { component: "circle", x: 0, y: 0, data: { x: 50, y: 60, radius: 5, stroke: "black", strokeWeight: 2 } },
			f: { component: "frame", x: 0, y: 0, data: {} },
		},
		edges: {
			e1: { from: { node: "r", output: "value" }, to: { node: "c", input: "radius" } },
			e2: { from: { node: "c", output: "marks" }, to: { node: "f", input: "marks" } },
		},
		variables: {},
		functions: {},
	};

	const results = evaluate(document, components, { time: 0 });

	assert.deepEqual(results.f.outputs.marks, [
		{ type: "circle", x: 50, y: 60, radius: 30, fill: null, stroke: "black", strokeWeight: 2 },
	]);
});
