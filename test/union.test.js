import { test } from "node:test";
import assert from "node:assert/strict";
import * as union from "../components/union.js";
import { pathPoints } from "../core/handles.js";

const rect = (x, y, width, height) => ({ type: "rect", x, y, width, height });
const merge = (...columns) => union.transform({ marks: columns, precision: 1 }).marks[0].d;
// The area inside a d of straight subpaths, holes (wound the other way) taken out.
const area = (d) =>
	d.split("Z").filter(Boolean).reduce((sum, ring) => {
		const points = pathPoints(`${ring}Z`);
		return sum + points.reduce((s, p, i) => { const q = points[(i + 1) % points.length]; return s + p.x * q.y - q.x * p.y; }, 0) / 2;
	}, 0);

test("overlapping shapes from different wires merge into one outline", () => {
	const d = merge([rect(0, 0, 10, 10)], [rect(5, 5, 10, 10)]);
	assert.equal(d.match(/M/g).length, 1);
	assert.equal(Math.abs(area(d)), 175);
});

test("shapes apart stay apart, and nothing wired is an empty d", () => {
	assert.equal(merge([rect(0, 0, 1, 1), rect(5, 0, 1, 1)]).match(/M/g).length, 2);
	assert.equal(merge(), "");
});

test("a ring with a hole keeps the hole open", () => {
	const ring = [rect(0, 0, 10, 2), rect(0, 8, 10, 2), rect(0, 0, 2, 10), rect(8, 0, 2, 10)];
	const d = merge(ring);
	assert.equal(d.match(/M/g).length, 2);
	assert.equal(Math.abs(area(d)), 64);
});

test("paths count with their x and y, arcs and curves flattened, and group transforms baked in", () => {
	const half = { type: "path", d: "M0 0A10 10 0 0 1 0 20Z", x: 10, y: 0 };
	const d = merge([{ type: "group", x: 100, y: 0, rotation: 0, scale: 2, marks: [half] }]);
	const xs = pathPoints(d).map((p) => p.x);
	assert.ok(Math.abs(Math.min(...xs) - 120) < 1e-6 && Math.abs(Math.max(...xs) - 140) < 0.05);
	assert.ok(Math.abs(Math.abs(area(d)) - (Math.PI * 400) / 2) < 5);
});

test("circles and rounded rects are flattened into the union", () => {
	assert.ok(Math.abs(Math.abs(area(merge([{ type: "circle", x: 0, y: 0, radius: 10 }]))) - Math.PI * 100) < 1);
	const rounded = Math.abs(area(merge([{ ...rect(0, 0, 20, 20), cornerRadius: 5 }])));
	assert.ok(Math.abs(rounded - (400 - (4 - Math.PI) * 25)) < 1);
});

test("the outline is one path mark where its shapes are, styled by the union's own fields", () => {
	const { marks, handle } = union.transform({ marks: [[rect(0, 0, 10, 10)]], precision: 1, stroke: "red", strokeWeight: 3, fill: null }, { lineCap: "round", lineJoin: "bevel" });
	assert.equal(marks.length, 1);
	assert.deepEqual({ ...marks[0], d: undefined }, { type: "path", d: undefined, stroke: "red", strokeWeight: 3, fill: null, lineCap: "round", lineJoin: "bevel" });
	assert.ok(handle.hit({ x: 5, y: 5 }) && !handle.hit({ x: 15, y: 5 }));
	assert.equal(handle.move, undefined, "nothing to move: a union takes no part in a group move");
});

// polygon-clipping fails ("Unable to complete output ring") when edges nearly but not exactly
// coincide, as copies of one shape do when turned by floating-point rotations in an animation.
// This frame (found by fuzzing) failed before core/polygon-ops.js snapped points to a grid.
test("copies whose edges almost coincide still merge", () => {
	let seed = 3;
	const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
	let marks;
	for (let i = 0; i <= 1143; i++) {
		const rotation = 360 * random(), eps = 10 ** -(6 + 8 * random());
		const base = { type: "rect", x: -40, y: -20, width: 80, height: 40, cornerRadius: 10 * random() };
		marks = Array.from({ length: 6 }, (_, k) => ({ type: "group", rotation: rotation + (k % 2) * eps * 1e3, x: 100 + (k % 3) * eps, y: 100 + 30 * Math.floor(k / 3) * random(), marks: [base] }));
	}
	const d = union.outline(marks, 1);
	assert.equal(d.match(/M/g).length, 1);
});

// ---- padding: the merged outline pushed out (or in) by Clipper's offset.
const padded = (padding, paddingJoin, ...columns) => union.transform({ marks: columns, precision: 1, padding }, { paddingJoin }).marks[0].d;

test("padding pushes the merged outline out by that many points, with sharp corners by default", () => {
	const d = padded(2, "miter", [rect(0, 0, 10, 10)], [rect(5, 5, 10, 10)]);
	assert.equal(d.match(/M/g).length, 1);
	// The L-shaped union (175) grown by 2 on every side, corners kept square: 19 × 19 less the two 5 × 5 notches.
	assert.ok(Math.abs(Math.abs(area(d)) - (19 * 19 - 2 * 25)) < 0.01, `area ${area(d)}`);
});

test("round padding rounds the corners it makes, and shapes padded into each other merge", () => {
	const square = Math.abs(area(padded(2, "miter", [rect(0, 0, 10, 10)])));
	const round = Math.abs(area(padded(2, "round", [rect(0, 0, 10, 10)])));
	// Arcs are short straight pieces inside the true circle, so a little under its area.
	assert.ok(Math.abs(round - (100 + 4 * 10 * 2 + Math.PI * 4)) < 1.5, `round area ${round}`);
	assert.ok(round < square);
	assert.equal(padded(2, "miter", [rect(0, 0, 1, 1), rect(4, 0, 1, 1)]).match(/M/g).length, 1, "3 apart, padded 2: they touch and merge");
});

test("negative padding shrinks the outline, and a ring padded a little keeps its hole", () => {
	assert.ok(Math.abs(Math.abs(area(padded(-2, "miter", [rect(0, 0, 10, 10)]))) - 36) < 0.01);
	const ring = [rect(0, 0, 10, 2), rect(0, 8, 10, 2), rect(0, 0, 2, 10), rect(8, 0, 2, 10)];
	const d = padded(1, "miter", ring);
	assert.equal(d.match(/M/g).length, 2);
	assert.ok(Math.abs(Math.abs(area(d)) - (12 * 12 - 4 * 4)) < 0.01, `area ${area(d)}`);
});
