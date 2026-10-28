import test from "node:test";
import assert from "node:assert/strict";
import { routeAt, routePath, routePoints } from "../core/ties.js";

// Today's S-curve between two ports, written out by hand for the expected values.
const todaysPath = (from, to) => {
	const bend = Math.max(40, Math.abs(to.x - from.x) / 2);
	return `M ${from.x} ${from.y} C ${from.x + bend} ${from.y}, ${to.x - bend} ${to.y}, ${to.x} ${to.y}`;
};

test("a route of two ports draws exactly today's S-curve", () => {
	for (const [from, to] of [
		[{ x: 0, y: 0 }, { x: 300, y: 120 }],
		[{ x: 10, y: 50 }, { x: 30, y: -40 }], // short: bend floors at 40
		[{ x: 400, y: 0 }, { x: 100, y: 0 }], // backwards
	]) {
		assert.equal(routePath([from, to]), todaysPath(from, to));
	}
});

test("routeAt on two ports is the cubic's point at t", () => {
	const [from, to] = [{ x: 0, y: 0 }, { x: 200, y: 100 }];
	assert.deepEqual(routeAt([from, to], 0), from);
	assert.deepEqual(routeAt([from, to], 1), to);
	assert.deepEqual(routeAt([from, to], 0.5), { x: 100, y: 50 }); // symmetric S-curve passes its midpoint
});

test("routePoints samples the whole route, end to end", () => {
	const route = [{ x: 0, y: 0 }, { x: 100, y: 0, dir: { x: 1, y: 0 } }, { x: 200, y: 50 }];
	const points = routePoints(route, 10);
	assert.equal(points.length, 11);
	assert.deepEqual(points[0], route[0]);
	assert.deepEqual(points[5], { x: 100, y: 0 }); // the tie lies at the stretch boundary
	assert.deepEqual(points[10], route[2]);
});

test("a route through a point draws one cubic per stretch, tangent to the point's direction", () => {
	const route = [{ x: 0, y: 0 }, { x: 120, y: 60, dir: { x: 0, y: 1 } }, { x: 240, y: 0 }];
	// stretch 1 ends heading down: chord ≈ 134.16, tie handle = chord / 3; port handle = chord / 2
	const chord = Math.hypot(120, 60);
	const path = routePath(route);
	const [first, second] = path.split(" C ").slice(1);
	const nums = (s) => s.split(/[ ,]+/).filter(Boolean).map(Number);
	const a = nums(first);
	assert.ok(Math.abs(a[0] - Math.max(40, chord / 2)) < 1e-9 && a[1] === 0); // leaves the port horizontally
	assert.ok(Math.abs(a[2] - 120) < 1e-9 && Math.abs(a[3] - (60 - chord / 3)) < 1e-9); // arrives going down
	const b = nums(second);
	assert.ok(Math.abs(b[0] - 120) < 1e-9 && Math.abs(b[1] - (60 + chord / 3)) < 1e-9); // leaves going down
});

test("routeAt spreads t evenly across stretches", () => {
	const route = [{ x: 0, y: 0 }, { x: 100, y: 0, dir: { x: 1, y: 0 } }, { x: 200, y: 0 }];
	assert.deepEqual(routeAt(route, 0.5), { x: 100, y: 0 });
	assert.deepEqual(routeAt(route, 1), route[2]);
});
