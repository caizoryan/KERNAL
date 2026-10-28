import test from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../core/evaluate.js";
import { renderSVG } from "../app/renderers/svg.js";
import * as intersections from "../components/intersections/intersections.js";
import * as swirl from "../components/swirl/swirl.js";

const rect = (x, y, width, height) => ({ type: "rect", x, y, width, height });
const intersect = (marks) => intersections.transform({ marks: [marks], fill: "red" }).marks;
const area = (points) => Math.abs(points.reduce((sum, p, i) => { const q = points[(i + 1) % points.length]; return sum + p.x * q.y - q.x * p.y; }, 0)) / 2;

test("pairwise intersections are filled vector polygons, not touching edges", () => {
	const marks = intersect([rect(0, 0, 10, 10), rect(5, 5, 10, 10), rect(15, 5, 10, 10)]);
	assert.equal(marks.length, 1);
	assert.equal(marks[0].type, "polygon");
	assert.equal(marks[0].fill, "red");
	assert.equal(area(marks[0].points), 25);
	assert.match(renderSVG(marks, { width: 30, height: 30 }), /<polygon /);
});

test("concave polygons can produce multiple disconnected intersections", () => {
	const u = { type: "polygon", points: [[0, 0], [10, 0], [10, 10], [7, 10], [7, 3], [3, 3], [3, 10], [0, 10]].map(([x, y]) => ({ x, y })) };
	const marks = intersect([u, rect(-1, 5, 12, 3)]);
	assert.equal(marks.length, 2);
	assert.deepEqual(marks.map((mark) => area(mark.points)), [9, 9]);
});

test("nested group transformations are applied to polygon geometry", () => {
	const group = { type: "group", x: 10, y: 0, rotation: 90, marks: [{ type: "group", x: 2, y: 0, scale: 2, marks: [rect(0, 0, 2, 2)] }] };
	const marks = intersect([group, rect(6, 2, 4, 4)]);
	assert.equal(marks.length, 1);
	assert.ok(Math.abs(area(marks[0].points) - 16) < 1e-9);
});

test("swirl shape output feeds intersections, with the background disabled", () => {
	const document = { nodes: { s: { component: "swirl", data: { content: "shape", width: 140, height: 60, spacing: 34, length: 100, showBackground: "no" } }, i: { component: "intersections", data: { fill: "red" } } }, edges: { e: { from: { node: "s", output: "marks" }, to: { node: "i", input: "marks" } } } };
	const result = evaluate(document, { swirl, intersections });
	assert.ok(result.s.outputs.marks.every((mark) => mark.type === "polygon"));
	assert.ok(result.i.outputs.marks.length > 0);
	assert.ok(result.i.outputs.marks.every((mark) => mark.fill === "red"));
});

test("lines and unsupported shapes are ignored", () => {
	assert.deepEqual(intersect([{ type: "line", points: [{ x: 0, y: 0 }, { x: 10, y: 10 }] }, { type: "circle", x: 5, y: 5, radius: 5 }, rect(0, 0, 10, 10)]), []);
});
