import { test } from "node:test";
import assert from "node:assert/strict";
import * as trim from "../components/trim/trim.js";
import { pathPoints } from "../core/handles.js";

const square = { type: "rect", x: 0, y: 0, width: 10, height: 10 }; // 40 round, from (0, 0) clockwise
const line = { type: "line", points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] };
const d = (marks, data) => trim.transform({ marks: [marks] }, { start: 0, end: 1, offset: 0, mode: "each", precision: 1, ...data }).marks[0].d;
const length = (path) => path.split("M").filter(Boolean).reduce((sum, sub) => {
	const points = pathPoints(`M${sub}`);
	return sum + points.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - points[i].x, p.y - points[i].y), 0);
}, 0);

test("end draws a line on from its start", () => {
	assert.equal(d([line], { end: 0 }), "");
	assert.equal(d([line], { end: 0.25 }), "M0 0L25 0");
	assert.equal(d([line], { start: 0.5, end: 1 }), "M50 0L100 0");
});

test("a closed shape drawn whole stays closed; part of it is open", () => {
	assert.match(d([square]), /Z$/);
	const half = d([square], { end: 0.5 });
	assert.doesNotMatch(half, /Z/);
	assert.ok(Math.abs(length(half) - 20) < 1e-6);
	assert.deepEqual(pathPoints(half).at(-1), { x: 10, y: 10 });
});

test("offset slides the drawn part, wrapping round a closed line and clipped on an open one", () => {
	const wrapped = d([square], { end: 0.5, offset: 0.75 }); // from (0, 10) round through (0, 0) to (10, 0)
	assert.ok(Math.abs(length(wrapped) - 20) < 1e-6);
	assert.deepEqual(pathPoints(wrapped)[0], { x: 0, y: 10 });
	assert.deepEqual(pathPoints(wrapped).at(-1), { x: 10, y: 0 });
	assert.equal(d([line], { end: 0.5, offset: 0.75 }), "M75 0L100 0");
});

test("together draws the lines one after another; each draws them all at once", () => {
	const two = [line, { type: "line", points: [{ x: 0, y: 10 }, { x: 100, y: 10 }] }];
	assert.equal(d(two, { end: 0.5, mode: "together" }), "M0 0L100 0");
	assert.equal(d(two, { end: 0.5 }), "M0 0L50 0M0 10L50 10");
});

test("the output is one unfilled stroked path in the node's style", () => {
	const [mark] = trim.transform({ marks: [[line]], stroke: "red", strokeWeight: 3 }, { lineCap: "round", lineJoin: "round" }).marks;
	assert.deepEqual({ ...mark, d: undefined }, { type: "path", d: undefined, fill: null, stroke: "red", strokeWeight: 3, lineCap: "round", lineJoin: "round" });
});
