import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../core/evaluate.js";
import { framePlacements } from "../core/handles.js";
import * as number from "../components/number/number.js";
import * as circle from "../components/circle/circle.js";
import * as frame from "../components/frame/frame.js";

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

	assert.deepEqual(results.f.outputs.marks, [{ type: "circle", x: 50, y: 60, radius: 30, fill: null, stroke: "black", strokeWeight: 2 }]);
});

test("slider and slider2D offer their node data as numbers", async () => {
	const slider = await import("../components/slider/slider.js");
	const slider2D = await import("../components/slider2D/slider2D.js");
	const document = {
		nodes: {
			s: { component: "slider", x: 0, y: 0, data: { min: 0, max: 10, step: 1, value: 7 } },
			p: { component: "slider2D", x: 0, y: 0, data: { min: 0, max: 1, point: { x: 0.25, y: 0.75 } } },
		},
		edges: {},
		variables: {},
		functions: {},
	};

	const results = evaluate(document, { slider, slider2D }, { time: 0 });

	assert.deepEqual(results.s.outputs, { value: 7 });
	assert.deepEqual(results.p.outputs, { x: 0.25, y: 0.75 });
});

test("slider2D point edits replace legacy coordinates while wired axes override the point", async () => {
	const slider2D = await import("../components/slider2D/slider2D.js");
	const document = {
		nodes: {
			p: { component: "slider2D", data: { x: 10, y: 20, point: { x: 30, y: 40 } } },
			n: { component: "number", data: { value: 60 } },
		},
		edges: { e: { from: { node: "n", output: "value" }, to: { node: "p", input: "x" } } },
	};
	assert.deepEqual(evaluate(document, { slider2D, number }).p.outputs, { x: 60, y: 40 });
});

test("a node's result carries the inputs its Transform received and which slots are wired", () => {
	const document = {
		nodes: {
			r: { component: "number", data: { value: 30 } },
			c: { component: "circle", data: { x: 50, y: 60, radius: 5 } },
		},
		edges: { e: { from: { node: "r", output: "value" }, to: { node: "c", input: "radius" } } },
	};
	const { c } = evaluate(document, { number, circle });

	assert.equal(c.inputs.radius, 30);
	assert.equal(c.inputs.x, 50);
	assert.deepEqual(c.wired, ["radius"]);
	assert.deepEqual(evaluate(document, { number, circle }).r.wired, []);
});

test("errored nodes have no inputs, and an unwired node has an empty wired set", () => {
	const document = { nodes: { c: { component: "circle", data: {} }, m: { component: "missing", data: {} } }, edges: {} };
	const results = evaluate(document, { circle });
	assert.deepEqual(results.c.wired, []);
	assert.equal(results.m.inputs, undefined);
	assert.ok(results.m.error);
});

test("a Handle travels into a Frame with its node's marks, apart from them, and never enters its marks output", () => {
	const document = {
		nodes: {
			c: { component: "circle", data: { x: 50, y: 60, radius: 10 } },
			f: { component: "frame", data: {} },
		},
		edges: { m: { from: { node: "c", output: "marks" }, to: { node: "f", input: "marks" } } },
	};
	const { f } = evaluate(document, { circle, frame });
	const placed = framePlacements(f);
	assert.equal(placed.length, 1);
	assert.equal(placed[0].node, "c");
	assert.equal(typeof placed[0].handle.mount, "function");
	assert.equal(placed[0].handle.hit({ x: 55, y: 60 }), true);
	assert.equal(placed[0].handle.hit({ x: 80, y: 60 }), false);
	assert.deepEqual(f.outputs.marks.map((mark) => mark.type), ["circle"]);
	assert.deepEqual(Object.keys(f.outputs), ["marks"], "Handles stay out of the Frame's outputs, so exports and downstream edges never see them as values");
	assert.ok(!JSON.stringify(f.outputs.marks).includes("handle"), "Handles never enter the marks (ADR 0028)");
});

test("a Frame fed marks without Handles has no Handles", () => {
	const document = { nodes: { n: { component: "number", data: {} }, f: { component: "frame", data: {} } }, edges: { m: { from: { node: "n", output: "value" }, to: { node: "f", input: "width" } } } };
	assert.deepEqual(framePlacements(evaluate(document, { number, frame }).f), []);
});

test("reordering the edges into a collecting input re-evaluates the node", async () => {
	const { createEvaluator } = await import("../core/evaluate.js");
	const edge = (node) => ({ from: { node, output: "marks" }, to: { node: "f", input: "marks" } });
	const nodes = { a: { component: "circle", data: { x: 1 } }, b: { component: "circle", data: { x: 2 } }, f: { component: "frame", data: {} } };
	const first = { nodes, edges: { e1: edge("a"), e2: edge("b") } };
	const swapped = { nodes, edges: { e2: edge("b"), e1: edge("a") } };
	let latest;
	const evaluator = createEvaluator({ circle, frame }, { schedule: (run) => run(), onResults: (results) => (latest = results) });
	evaluator.update(first);
	assert.deepEqual(latest.f.outputs.marks.map((mark) => mark.x), [1, 2]);
	evaluator.update(swapped);
	assert.deepEqual(latest.f.outputs.marks.map((mark) => mark.x), [2, 1]);
});
