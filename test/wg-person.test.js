import { test } from "node:test";
import assert from "node:assert/strict";
import * as person from "../components/wg-person/wg-person.js";
import * as columns from "../components/columns.js";

const arm = (side, { reach = 30, stub = 20, armpit = 20, curve = 0, angle = 0 } = {}) => ({
	[`${side}Reach`]: reach,
	[`${side}Stub`]: stub,
	[`${side}Armpit`]: armpit,
	[`${side}Curve`]: curve,
	[`${side}Angle`]: angle,
});
const base = { torsoWidth: 40, height: 100, handRadius: 0, ...arm("left"), ...arm("right"), head: "no", headRadius: 10, headGap: 5, headOffset: 0 };
const both = (options) => ({ ...base, ...arm("left", options), ...arm("right", options) });

// Every x, y pair a path's commands name, as "x,y" strings.
const pairs = (d) => [...d.matchAll(/[ML]([-\d.]+) ([-\d.]+)/g)].map(([, x, y]) => `${Number(x)},${Number(y)}`);

test("level arms run from each hand along the shoulder line to the torso", () => {
	const { d, body, torso, torsoCentre } = person.transform(base);
	assert.equal(d, "M0 0L30 0L70 0L100 0L100 20L70 20L70 100L30 100L30 20L0 20Z");
	assert.equal(body, d);
	assert.deepEqual(torso, { x: 30, y: 0, width: 40, height: 100 });
	assert.equal(torsoCentre, 50);
});

test("a stub of 0 brings each hand to a point", () => {
	const { d } = person.transform(both({ stub: 0, armpit: 30 }));
	assert.equal(d, "M0 0L30 0L70 0L100 0L70 30L70 100L30 100L30 30Z");
});

test("curve bends the underside: above 0 hollows the armpit, below 0 swells it", () => {
	const hollow = person.transform({ ...base, ...arm("right", { stub: 10, armpit: 40, curve: 1 }) }).d;
	assert.match(hollow, /L100 10Q70 10 70 40L70 100/);
	const swell = person.transform({ ...base, ...arm("right", { stub: 10, armpit: 40, curve: -1 }) }).d;
	assert.match(swell, /L100 10Q100 40 70 40L70 100/);
	const half = person.transform({ ...base, ...arm("left", { stub: 10, armpit: 40, curve: 0.5 }) }).d;
	assert.match(half, /L30 40Q22.5 17.5 0 10Z/);
});

test("angle raises an arm about its armpit, its top edge cut off at the shoulder line", () => {
	const { d } = person.transform({ ...base, ...arm("right", { reach: 50, stub: 20, armpit: 20, angle: 90 }) });
	assert.equal(d, "M0 0L30 0L50 0L50 -30L70 -30L70 20L70 100L30 100L30 20L0 20Z");
	const lowered = person.transform({ ...base, ...arm("right", { reach: 30, stub: 20, armpit: 20, angle: -90 }) }).d;
	assert.equal(lowered, "M0 0L30 0L90 0L90 50L70 50L70 20L70 100L30 100L30 20L0 20Z");
});

test("the same arm on either side is a mirror image across the torso's centre", () => {
	const { d, torsoCentre } = person.transform(both({ reach: 40, stub: 12, armpit: 35, angle: 35 }));
	const points = new Set(pairs(d));
	for (const pair of points) {
		const [x, y] = pair.split(",").map(Number);
		assert.ok(points.has(`${Math.round((2 * torsoCentre - x) * 100) / 100},${y}`), `no mirror of ${pair}`);
	}
});

test("arms raised so far their top edges cross meet in one point above the torso", () => {
	const { d, torsoCentre } = person.transform(both({ reach: 120, stub: 20, armpit: 40, angle: 80 }));
	const [, between] = pairs(d);
	const [x, y] = between.split(",").map(Number);
	assert.equal(x, torsoCentre);
	assert.ok(y < 0);
	assert.equal(pairs(d).filter((pair) => pair === between).length, 1);
});

test("handRadius rounds each hand's corners, and only those", () => {
	const square = person.transform({ ...base, handRadius: 2 }).d;
	const arcs = square.match(/A[^A-Z]+/g);
	assert.equal(arcs.length, 4);
	for (const arc of arcs) assert.match(arc, /^A2 2 0 0 [01] /);
	assert.match(square, /L70 20L70 100L30 100L30 20L/);
	assert.equal(person.transform({ ...both({ stub: 0 }), handRadius: 2 }).d.match(/A/g).length, 2);
});

test("a rounded hand leads into a curved underside without a kink", () => {
	const { d } = person.transform({ ...base, handRadius: 4, ...arm("right", { stub: 10, armpit: 40, curve: 1 }) });
	const [, ax, ay, qx, qy] = d.match(/A[\d.]+ [\d.]+ 0 0 [01] ([\d.]+) ([\d.]+)Q([\d.]+) ([\d.]+)/).map(Number);
	assert.equal(ay, qy);
	assert.ok(ax > qx);
});

test("head draws a circle over the torso's centre, headGap above the shoulder line", () => {
	const off = person.transform(base);
	const on = person.transform({ ...base, head: "yes", headOffset: 3 });
	assert.equal(on.body, off.d);
	assert.equal(on.d, `${off.d}M43 -15A10 10 0 1 0 63 -15A10 10 0 1 0 43 -15Z`);
});

test("columns stand each wire's marks side by side, tops lined up, gap apart", () => {
	const a = [{ type: "path", d: "M0 0L100 0", x: 50, y: 20 }];
	const b = [{ type: "rect", x: 5, y: 7, width: 30, height: 10 }];
	const { marks } = columns.transform({ marks: [a, b], x: 10, y: 0, gap: 4, columnWidth: 0 });
	assert.deepEqual(marks.map(({ x, y }) => ({ x, y })), [
		{ x: -40, y: -20 },
		{ x: 109, y: -7 },
	]);
	const fixed = columns.transform({ marks: [a, b], x: 0, y: 0, gap: 0, columnWidth: 60 }).marks;
	assert.equal(fixed[1].x, 55);
});

test("columns lay out each column's box for its Handle, and its Handle hits the box around them", () => {
	const a = [{ type: "rect", x: 0, y: 0, width: 10, height: 20 }];
	const b = [{ type: "rect", x: 0, y: 0, width: 30, height: 5 }];
	const inputs = { marks: [a, b], x: 5, y: 1, gap: 4, columnWidth: 0 };
	assert.deepEqual(columns.layout(inputs).map(({ left, top, width, height }) => ({ left, top, width, height })), [
		{ left: 5, top: 1, width: 10, height: 20 },
		{ left: 19, top: 1, width: 30, height: 5 },
	]);
	const { handle } = columns.transform(inputs);
	assert.ok(handle.hit({ x: 48, y: 20 }));
	assert.ok(!handle.hit({ x: 50, y: 20 }));
});
