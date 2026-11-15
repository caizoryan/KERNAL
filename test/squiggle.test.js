import { test } from "node:test";
import assert from "node:assert/strict";
import * as squiggle from "../components/squiggle.js";
import { markLines } from "../core/mark-rings.js";

const base = { amplitude: 10, wavelength: 40, phase: 0, shape: "zigzag", wobble: 0, seed: 0, stroke: "black", strokeWeight: 2, fill: null };
const run = (fields) => squiggle.transform({ ...base, ...fields });
// The points a `d` of M, L and C commands passes through.
const through = (d) => [...d.matchAll(/([ML])(-?[\d.]+) (-?[\d.]+)|C\S+ \S+ \S+ \S+ (-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[2] ?? m[4]), Number(m[3] ?? m[5])]);

test("markLines reads line marks, open subpaths and closed shapes, group transforms applied", () => {
	const lines = markLines([
		{ type: "line", points: [{ x: 0, y: 0 }, { x: 10, y: 0 }] },
		{ type: "group", x: 5, y: 5, marks: [{ type: "path", d: "M0 0L10 0M0 10L10 10L10 20Z", x: 1, y: 0 }] },
		{ type: "rect", x: 0, y: 0, width: 4, height: 2 },
		{ type: "text", x: 0, y: 0, text: "no line" },
	]);
	assert.deepEqual(lines, [
		{ points: [{ x: 0, y: 0 }, { x: 10, y: 0 }], closed: false },
		{ points: [{ x: 6, y: 5 }, { x: 16, y: 5 }], closed: false },
		{ points: [{ x: 6, y: 15 }, { x: 16, y: 15 }, { x: 16, y: 25 }], closed: true },
		{ points: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 2 }, { x: 0, y: 2 }], closed: true },
	]);
});

test("a zigzag starts and ends on an open path, its crests amplitude to either side", () => {
	const { d, marks } = run({ d: "M0 0L100 0" });
	// 100 points of 40-point waves fit as five half-waves of 20: crests at 10, 30, 50, 70, 90.
	assert.equal(d, "M0 0 L10 -10 L30 10 L50 -10 L70 10 L90 -10 L100 0");
	assert.deepEqual(marks, [{ type: "path", d, x: 0, y: 0, fill: null, stroke: "black", strokeWeight: 2, lineCap: "round", lineJoin: "round" }]);
});

test("a wave is a curve through its crossings and crests", () => {
	const { d } = run({ d: "M0 0L80 0", shape: "wave" });
	assert.deepEqual(through(d), [[0, 0], [10, -10], [20, 0], [30, 10], [40, 0], [50, -10], [60, 0], [70, 10], [80, 0]]);
	assert.equal((d.match(/C/g) ?? []).length, 8);
});

test("marks wired into path win over d, and every line is squiggled", () => {
	const path = [{ type: "line", points: [{ x: 0, y: 0 }, { x: 40, y: 0 }] }, { type: "line", points: [{ x: 0, y: 50 }, { x: 0, y: 90 }] }];
	const { d } = run({ d: "M0 0L100 0", path: [path] });
	assert.equal(d, "M0 0 L10 -10 L30 10 L40 0 M0 50 L10 60 L-10 80 L0 90");
});

test("a whole number of waves goes round a closed path, which stays closed", () => {
	// A 400-point square at 30-point waves: 13 waves, 26 crests.
	const { d } = run({ path: [{ type: "rect", x: 0, y: 0, width: 100, height: 100 }], wavelength: 30 });
	assert.match(d, / Z$/);
	assert.equal(through(d).length, 26);
	const wave = run({ path: [{ type: "rect", x: 0, y: 0, width: 100, height: 100 }], wavelength: 30, shape: "wave" }).d;
	assert.match(wave, / Z$/);
	assert.equal((wave.match(/C/g) ?? []).length, 52);
});

test("phase slides the wave along the path", () => {
	// Half a wave on: the crests swap sides.
	assert.equal(run({ d: "M0 0L80 0", phase: 0.5 }).d, "M0 0 L10 10 L30 -10 L50 10 L70 -10 L80 0");
	// A quarter on: the ends sit on crests.
	assert.deepEqual(through(run({ d: "M0 0L80 0", phase: 0.25 }).d), [[0, 10], [20, -10], [40, 10], [60, -10], [80, 10]]);
});

test("wobble moves crests by stable amounts, within bounds, and seed picks others", () => {
	const even = through(run({ d: "M0 0L400 0" }).d);
	const wobbly = run({ d: "M0 0L400 0", wobble: 1 });
	assert.deepEqual(run({ d: "M0 0L400 0", wobble: 1 }), wobbly);
	assert.notEqual(run({ d: "M0 0L400 0", wobble: 1, seed: 1 }).d, wobbly.d);
	const points = through(wobbly.d);
	assert.equal(points.length, even.length);
	assert.deepEqual([points[0], points.at(-1)], [[0, 0], [400, 0]]);
	points.slice(1, -1).forEach(([x, y], i) => {
		assert.ok(Math.abs(x - even[i + 1][0]) <= 6 + 1e-9, "a crest stays within its half-wave");
		assert.ok(Math.abs(y) >= 4 - 1e-9 && Math.abs(y) <= 16 + 1e-9 && Math.sign(y) === Math.sign(even[i + 1][1]));
	});
	assert.ok(points.some(([x, y], i) => x !== even[i][0] || y !== even[i][1]));
});

test("no path, or a path with no length, gives no marks", () => {
	assert.deepEqual(run({ d: "" }), { d: "", marks: [] });
	assert.deepEqual(run({ d: "M5 5L5 5" }), { d: "", marks: [] });
});
