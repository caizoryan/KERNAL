import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../core/evaluate.js";
import * as circle from "../components/circle/circle.js";
import * as group from "../components/group.js";
import * as frame from "../components/frame/frame.js";
import * as rect from "../components/rect/rect.js";
import * as line from "../components/line/line.js";
import * as text from "../components/text/text.js";
import * as image from "../components/image.js";
import { markBounds } from "../core/handles.js";

const components = { circle, group, frame, rect, line, text, image };

const graph = (nodes, edges) => ({ nodes, edges, variables: {}, functions: {} });
const node = (component, data = {}) => ({ component, x: 0, y: 0, data });
const edge = (from, output, to, input) => ({ from: { node: from, output }, to: { node: to, input } });

test("a group wraps the marks it receives with its transform", () => {
	const document = graph(
		{
			c: node("circle", { x: 0, y: 0, radius: 10 }),
			g: node("group", { x: 100, y: 50, rotation: 90, scale: 2 }),
			f: node("frame"),
		},
		{ e1: edge("c", "marks", "g", "marks"), e2: edge("g", "marks", "f", "marks") }
	);

	const results = evaluate(document, components);

	assert.deepEqual(results.f.outputs.marks, [
		{
			type: "group",
			x: 100,
			y: 50,
			rotation: 90,
			scale: 2,
			originX: 0,
			originY: 0,
			marks: [{ type: "circle", x: 0, y: 0, radius: 10, fill: null, stroke: "black", strokeWeight: 1 }],
		},
	]);
});

test("rect, line, text and image nodes each output one mark from their node data", () => {
	const document = graph(
		{
			r: node("rect", { x: 10, y: 20, width: 30, height: 40, fill: "red", stroke: null }),
			l: node("line", { x1: 0, y1: 0, x2: 72, y2: 36, strokeWeight: 2 }),
			t: node("text", { x: 5, y: 6, text: "hello", fontSize: 18 }),
			i: node("image", { x: 1, y: 2, width: 144, src: "/documents/a.png" }),
		},
		{}
	);

	const results = evaluate(document, components);

	assert.deepEqual(results.r.outputs.marks, [
		{ type: "rect", x: 10, y: 20, width: 30, height: 40, cornerRadius: 0, fill: "red", stroke: null, strokeWeight: 1 },
	]);
	assert.deepEqual(results.l.outputs.marks, [
		{
			type: "line",
			points: [
				{ x: 0, y: 0 },
				{ x: 72, y: 36 },
			],
			stroke: "black",
			strokeWeight: 2,
		},
	]);
	assert.deepEqual(results.t.outputs.marks, [
		{
			type: "text",
			x: 5,
			y: 6,
			width: 100,
			height: 100,
			text: "hello",
			fontSize: 18,
			leading: 18,
			fontFamily: "sans-serif",
			fill: "black",
		},
	]);
	assert.deepEqual(results.i.outputs.marks, [{ type: "image", x: 1, y: 2, width: 144, src: "/documents/a.png" }]);
});

test("a line fed points draws through all of them", () => {
	const points = [
		{ x: 0, y: 0 },
		{ x: 10, y: 0 },
		{ x: 10, y: 10 },
	];
	const document = graph({ l: node("line", { points }) }, {});

	const results = evaluate(document, components);

	assert.deepEqual(results.l.outputs.marks[0].points, points);
});

test("a Frame keeps the marks it receives in edge order, including a group's", () => {
	const document = graph(
		{ c: node("circle"), g: node("group", { x: 20 }), r: node("rect"), f: node("frame") },
		{
			e1: edge("c", "marks", "g", "marks"),
			e2: edge("g", "marks", "f", "marks"),
			e3: edge("r", "marks", "f", "marks"),
			e4: edge("c", "marks", "f", "marks"),
		}
	);
	const results = evaluate(document, components);
	assert.deepEqual(results.f.outputs.marks, [...results.g.outputs.marks, ...results.r.outputs.marks, ...results.c.outputs.marks]);
});

test("a Frame with an index shows only the Nth received set of marks", () => {
	const document = graph(
		{ a: node("circle", { x: 1 }), b: node("rect", { x: 2 }), w: node("circle"), f: node("frame", { index: 1 }) },
		{
			e0: edge("w", "radius", "f", "width"),
			e1: edge("a", "marks", "f", "marks"),
			e2: edge("b", "marks", "f", "marks"),
		}
	);
	const results = evaluate(document, components);
	assert.deepEqual(results.f.outputs.marks, results.b.outputs.marks);
});

test("an edge from an output a component no longer has delivers nothing and breaks nothing", () => {
	const document = graph(
		{ r: node("rect"), f: node("frame") },
		{ e1: edge("r", "draw", "f", "draw"), e2: edge("r", "marks", "f", "marks") }
	);
	const results = evaluate(document, components);
	assert.deepEqual(results.f.outputs.marks, results.r.outputs.marks);
});

test("a group rotates and scales about its origin, which stays put", () => {
	const document = graph(
		{
			r: node("rect", { x: 0, y: 0, width: 100, height: 40, stroke: null }),
			g: node("group", { rotation: 90, originX: 50, originY: 20 }),
		},
		{ e1: edge("r", "marks", "g", "marks") }
	);

	const [group] = evaluate(document, components).g.outputs.marks;

	const box = markBounds(group);
	assert.deepEqual(Object.fromEntries(Object.entries(box).map(([side, at]) => [side, Math.round(at)])), { left: 30, top: -30, right: 70, bottom: 70 });
});

test("a group's opacity fades its marks together, and 1 adds nothing", () => {
	const base = { marks: [[{ type: "rect", x: 0, y: 0, width: 1, height: 1 }]], x: 0, y: 0, rotation: 0, scale: 1, originX: 0, originY: 0 };
	assert.equal(group.transform({ ...base, opacity: 0.25 }).marks[0].opacity, 0.25);
	assert.equal("opacity" in group.transform({ ...base, opacity: 1 }).marks[0], false);
	assert.equal(group.transform({ ...base, opacity: 2 }).marks[0].opacity, undefined, "1 or more adds nothing");
});
