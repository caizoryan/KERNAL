import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../core/evaluate.js";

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

test("repeat turns each copy a further step about its origin", async () => {
	const { evaluate } = await import("../core/evaluate.js");
	const repeat = await import("../components/repeat.js");
	const rect = await import("../components/rect/rect.js");
	const document = {
		nodes: { r: { component: "rect", data: { x: 5, y: 6, width: 10, height: 10 } }, p: { component: "repeat", data: { count: 3, stepX: 0, stepY: 0, rotation: 30, originX: 10, originY: 11 } } },
		edges: { e: { from: { node: "r", output: "marks" }, to: { node: "p", input: "marks" } } },
	};
	const { marks } = evaluate(document, { repeat, rect }).p.outputs;
	assert.deepEqual(marks.map((mark) => [mark.rotation, mark.originX, mark.originY]), [[0, 10, 11], [30, 10, 11], [60, 10, 11]]);
	assert.deepEqual(marks.map((mark) => mark.scale), [1, 1, 1], "scale defaults to 1");
});

test("repeat scales each copy a further step about its origin, compounding", async () => {
	const { evaluate } = await import("../core/evaluate.js");
	const repeat = await import("../components/repeat.js");
	const rect = await import("../components/rect/rect.js");
	const document = {
		nodes: { r: { component: "rect", data: { x: 5, y: 6, width: 10, height: 10 } }, p: { component: "repeat", data: { count: 4, stepX: 0, stepY: 0, scale: 0.5, originX: 10, originY: 11 } } },
		edges: { e: { from: { node: "r", output: "marks" }, to: { node: "p", input: "marks" } } },
	};
	const { marks } = evaluate(document, { repeat, rect }).p.outputs;
	assert.deepEqual(marks.map((mark) => [mark.scale, mark.originX, mark.originY]), [[1, 10, 11], [0.5, 10, 11], [0.25, 10, 11], [0.125, 10, 11]]);
});
