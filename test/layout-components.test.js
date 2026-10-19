import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../core/evaluate.js";

// Seam 1: authored graph packets retain their names through collection and extraction.
test("collected graphic dimensions can be extracted and added by name", async () => {
	const components = Object.fromEntries(
		await Promise.all(
			["number", "ObjectCollect", "ObjectGet", "keyed-add", "NamedObject", "colorSliders", "quad-grid", "booklet"].map(async (id) => [
				id,
				await import(`../components/${id}.js`),
			])
		)
	);
	const document = {
		nodes: {
			a: { component: "number", data: { key: "width", value: 30 } },
			b: { component: "number", data: { key: "width", value: 12 } },
			sum: { component: "keyed-add", data: {} },
			collect: { component: "ObjectCollect", data: {} },
			get: { component: "ObjectGet", data: { key: "width" } },
		},
		edges: {
			a: { from: { node: "a" }, to: { node: "sum" } },
			b: { from: { node: "b" }, to: { node: "sum" } },
			c: { from: { node: "a" }, to: { node: "collect" } },
			d: { from: { node: "b" }, to: { node: "collect" } },
			e: { from: { node: "collect" }, to: { node: "get" } },
		},
		variables: {},
		functions: {},
	};
	const results = evaluate(document, components);
	assert.deepEqual(results.sum.outputs, { width: 42 });
	assert.deepEqual(results.get.outputs, { value: [30, 12] });
});

test("quad grid preserves legacy parent and quadrant ordering and optional point marks", async () => {
	const grid = await import("../components/quad-grid.js");
	const results = evaluate(
		{
			nodes: {
				grid: {
					component: "quad-grid",
					data: {
						width: 100,
						height: 80,
						points: [
							{ x: 10, y: 10 },
							{ x: 90, y: 70 },
						],
						drawPoints: 1,
					},
				},
			},
			edges: {},
			variables: {},
			functions: {},
		},
		{ "quad-grid": grid }
	);
	const marks = results.grid.outputs.marks[0].marks;
	assert.deepEqual(
		marks.slice(0, 5).map(({ x, y, width, height }) => [x, y, width, height]),
		[
			[0, 0, 100, 80],
			[0, 0, 50, 40],
			[50, 0, 50, 40],
			[0, 40, 50, 40],
			[50, 40, 50, 40],
		]
	);
	assert.deepEqual(marks.slice(5), [
		{ type: "circle", x: 10, y: 10, fill: "brown", radius: 2 },
		{ type: "circle", x: 90, y: 70, fill: "brown", radius: 2 },
	]);
});

test("repeat copies the marks it receives, each a further step along", async () => {
	const { evaluate } = await import("../core/evaluate.js");
	const repeat = await import("../components/repeat.js");
	const rect = await import("../components/rect/rect.js");
	const document = {
		nodes: { r: { component: "rect", data: { x: 5, y: 6, width: 10, height: 10 } }, p: { component: "repeat", data: { count: 3, stepX: 20, stepY: 4 } } },
		edges: { e: { from: { node: "r", output: "marks" }, to: { node: "p", input: "marks" } } },
	};
	const { marks } = evaluate(document, { repeat, rect }).p.outputs;
	assert.deepEqual(marks.map((mark) => [mark.type, mark.x, mark.y]), [["group", 0, 0], ["group", 20, 4], ["group", 40, 8]]);
	assert.deepEqual(marks[2].marks.map((mark) => [mark.type, mark.x, mark.y]), [["rect", 5, 6]]);
});
