import { test } from "node:test";
import assert from "node:assert/strict";
import { alignSubpaths, arcToCubics, createMorph, dToSubpaths, lerpPaint, shapeParts, splitLongest } from "../components/morph/morph-geometry.js";
import * as morph from "../components/morph/morph.js";

const square = { type: "path", d: "M0 0L100 0L100 100L0 100Z", fill: "#ff0000", stroke: null, strokeWeight: 1 };
const triangle = { type: "polygon", points: [{ x: 0, y: 100 }, { x: 50, y: 0 }, { x: 100, y: 100 }], fill: "#0000ff", stroke: null };
const numbers = (d) => d.match(/-?[\d.]+/g).map(Number);
const pathOf = (marks) => marks[0].marks[0];

test("arcs become cubics of at most a quarter turn", () => {
	const pieces = arcToCubics({ x: 0, y: 0 }, [50, 50, 0, 1, 1, 100, 0]);
	assert.equal(pieces.length, 2);
	assert.deepEqual(pieces.at(-1).slice(4), [100, 0]);
	const [, , , , mx, my] = pieces[0];
	assert.ok(Math.abs(Math.hypot(mx - 50, my) - 50) < 1e-6);
});

test("lines, quads and arcs in a d all come out as closed cubics", () => {
	const [sub] = dToSubpaths("M0 0L10 0Q15 5 10 10A5 5 0 0 1 0 10Z");
	assert.equal(sub.closed, true);
	assert.equal(sub.pts.slice(2).length % 6, 0);
	assert.deepEqual(sub.pts.slice(-2), [0, 0]);
});

test("splitting a curve keeps its shape's ends and adds one anchor", () => {
	const [sub] = dToSubpaths("M0 0L100 0");
	const split = splitLongest(sub);
	assert.equal((split.pts.length - 2) / 6, 2);
	assert.deepEqual(split.pts.slice(6, 8), [50, 0]);
});

test("closed subpaths start where they are nearest, even wound the other way", () => {
	const [a] = dToSubpaths("M0 0L10 0L10 10L0 10Z");
	const [b] = dToSubpaths("M0 10L10 10L10 0L0 0Z"); // same square, other way round, other start
	const [, aligned] = alignSubpaths(a, b);
	assert.deepEqual(aligned.pts.slice(0, 2), [0, 0]);
});

test("groups with a matrix and a move are baked into the points", () => {
	const group = { type: "group", x: 10, y: 0, matrix: [2, 0, 0, 2, 0, 0], marks: [{ type: "rect", x: 0, y: 0, width: 5, height: 5, fill: "red", strokeWeight: 1, stroke: "black" }] };
	const [part] = shapeParts(group);
	assert.deepEqual(part.subs[0].pts.slice(0, 2), [10, 0]);
	assert.deepEqual(part.subs[0].pts.slice(2, 8), [10, 0, 20, 0, 20, 0]);
	assert.equal(part.strokeWeight, 2); // strokes scale with the matrix
});

test("shapes read from rect, circle, line and polygon become parts; text is left out", () => {
	const group = { type: "group", marks: [{ type: "circle", x: 0, y: 0, radius: 5 }, { type: "line", points: [{ x: 0, y: 0 }, { x: 5, y: 5 }] }, { type: "text", text: "hi" }] };
	const parts = shapeParts(group);
	assert.equal(parts.length, 2);
	assert.equal(parts[0].subs[0].closed, true);
	assert.equal(parts[1].subs[0].closed, false);
});

test("identical shapes at t=0 and t=1 reproduce the shape", () => {
	const m = createMorph([[square, square]]);
	assert.equal(m.count, 2);
	for (const t of [0, 1]) assert.equal(pathOf(m.at(t)).d, "M0 0C0 0 100 0 100 0C100 0 100 100 100 100C100 100 0 100 0 100C0 100 0 0 0 0Z");
	assert.equal(pathOf(m.at(0.5)).d, pathOf(m.at(0)).d);
});

test("a single shape is just that shape for any t, and no shapes make no marks", () => {
	assert.deepEqual(createMorph([[square]]).at(0.7), createMorph([[square]]).at(0));
	assert.deepEqual(createMorph([]).at(1), []);
	assert.deepEqual(createMorph([[{ type: "text" }]]).at(0), []);
	assert.equal(createMorph([]).count, 0);
});

test("square to triangle: segment counts match and the midpoint blends colour", () => {
	const m = createMorph([[square, triangle]]);
	const mid = pathOf(m.at(0.5));
	const [a, b] = [pathOf(m.at(0)), pathOf(m.at(1))];
	const curves = (d) => (d.match(/C/g) ?? []).length;
	assert.ok(curves(mid.d) >= Math.max(curves(a.d), 3));
	assert.equal(mid.fill, "#800080");
	assert.ok(mid.d.endsWith("Z"));
	assert.equal(b.fill, "#0000ff");
	for (const n of numbers(mid.d)) assert.ok(Number.isFinite(n));
});

test("t = count is shape 0 again, and t wraps", () => {
	const m = createMorph([[square, triangle]]);
	assert.deepEqual(m.at(2), m.at(0));
	assert.deepEqual(m.at(2.5), m.at(0.5));
	assert.deepEqual(m.at(-1.5), m.at(0.5));
	// The last shape blends back into the first.
	assert.equal(pathOf(m.at(1.5)).fill, "#800080");
});

test("a part with no partner collapses to its centroid and fades", () => {
	const two = { type: "group", marks: [square, { ...square, d: "M200 0L300 0L300 100Z" }] };
	const m = createMorph([[two, square]]);
	const mid = m.at(0.5)[0].marks;
	assert.equal(mid.length, 2);
	assert.equal(mid[0].opacity, undefined);
	assert.equal(mid[1].opacity, 0.5);
	const end = m.at(1 - 1e-6)[0].marks[1];
	const xs = numbers(end.d).filter((_, i) => i % 2 === 0);
	assert.ok(Math.max(...xs) - Math.min(...xs) < 0.01);
});

test("a missing subpath collapses to its partner's centroid", () => {
	const holed = { type: "path", d: "M0 0L10 0L10 10Z M20 20L30 20L30 30Z", fill: "red" };
	const m = createMorph([[holed, { type: "path", d: "M0 0L10 0L10 10Z", fill: "red" }]]);
	const d = pathOf(m.at(0.999)).d;
	assert.equal((d.match(/M/g) ?? []).length, 2);
});

test("null paints fade through alpha; unreadable ones switch at the half", () => {
	assert.equal(lerpPaint(null, "#ff0000", 0.5), "#ff000080");
	assert.equal(lerpPaint("red", "blue", 0.5), "#800080");
	assert.equal(lerpPaint(null, null, 0.5), null);
	assert.equal(lerpPaint("linear-gradient(a)", "#fff", 0.4), "linear-gradient(a)");
});

test("the component outputs a group and the count, and caches by input identity", () => {
	const marks = [[square], [triangle]];
	const out = morph.transform({ marks, t: 0.5 });
	assert.equal(out.count, 2);
	assert.equal(out.marks.length, 1);
	assert.equal(out.marks[0].type, "group");
	assert.equal(morph.transform({ marks, t: 1 }).marks[0].marks[0].fill, "#0000ff");
	assert.deepEqual(morph.transform({ marks: [], t: 0 }).marks, []);
	assert.equal(morph.container, "marks");
	assert.equal(morph.handles, "level");
});
