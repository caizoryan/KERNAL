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

// ---- tie layout: direction, slots, routes
import { tieLayout } from "../core/ties.js";

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg ?? ""} ${a} ≉ ${b}`);

// Three edges from stacked outputs at x=0 to stacked inputs at x=400, all through one tie at (200, 100).
const bundle = (ends, ties = { t: { x: 200, y: 100 } }, edgeTies = ["t"]) =>
	tieLayout({ ties, edges: Object.fromEntries(Object.keys(ends).map((id) => [id, { ties: edgeTies }])), ends });

test("a tie's direction runs from where its edges arrive from to where they leave to", () => {
	const { ties } = bundle({ a: { from: { x: 0, y: 0 }, to: { x: 400, y: 200 } } });
	const mag = Math.hypot(400, 200);
	near(ties.t.dir.x, 400 / mag);
	near(ties.t.dir.y, 200 / mag);
});

test("a degenerate direction falls back to horizontal", () => {
	const { ties } = bundle({ a: { from: { x: 200, y: 100 }, to: { x: 200, y: 100 } } });
	assert.deepEqual(ties.t.dir, { x: 1, y: 0 });
});

test("edges pass a tie side by side, pitch apart, centred, ordered by where they arrive from", () => {
	// horizontal bundle: bar is vertical, axis runs down. Arrivals at y = 50, 100, 150 → slots top to bottom.
	const ends = {
		low: { from: { x: 0, y: 150 }, to: { x: 400, y: 100 } },
		high: { from: { x: 0, y: 50 }, to: { x: 400, y: 100 } },
		mid: { from: { x: 0, y: 100 }, to: { x: 400, y: 100 } },
	};
	const { routes, ties } = bundle(ends);
	const slot = (id) => routes[id][1];
	near(Math.abs(ties.t.dir.x), 1);
	const ys = ["high", "mid", "low"].map((id) => slot(id).y);
	const sorted = [...ys].sort((p, q) => p - q);
	assert.deepEqual(ys, sorted); // high above mid above low
	near(ys[1] - ys[0], 6);
	near(ys[2] - ys[1], 6);
	near((ys[0] + ys[2]) / 2, 100); // centred on the tie
	for (const id of Object.keys(ends)) assert.deepEqual(routes[id][1].dir, ties.t.dir); // parallel at the bar
});

test("moving a source node re-sorts the slots so edges enter without crossing", () => {
	const ends = (aY, bY) => ({ a: { from: { x: 0, y: aY }, to: { x: 400, y: 100 } }, b: { from: { x: 0, y: bY }, to: { x: 400, y: 100 } } });
	const first = bundle(ends(0, 60)).routes;
	assert.ok(first.a[1].y < first.b[1].y);
	const swapped = bundle(ends(120, 60)).routes;
	assert.ok(swapped.a[1].y > swapped.b[1].y);
});

test("an untied edge's route is just its ports", () => {
	const { routes } = tieLayout({ ties: {}, edges: { a: {} }, ends: { a: { from: { x: 0, y: 0 }, to: { x: 5, y: 5 } } } });
	assert.deepEqual(routes.a, [{ x: 0, y: 0 }, { x: 5, y: 5 }]);
});

test("a tie id that is not in the Document is ignored", () => {
	const { routes } = bundle({ a: { from: { x: 0, y: 0 }, to: { x: 5, y: 5 } } }, {}, ["gone"]);
	assert.equal(routes.a.length, 2);
});

test("a one-edge tie is a bend point at the tie itself", () => {
	const { routes } = bundle({ a: { from: { x: 0, y: 0 }, to: { x: 400, y: 0 } } });
	near(routes.a[1].x, 200);
	near(routes.a[1].y, 100);
});

// ---- the ⌥ line
import { crossedEdges } from "../core/ties.js";

const flat = (y) => [{ x: 0, y }, { x: 400, y }];

test("a line across edges finds them, with the tie at the mean of the crossing points", () => {
	const routes = { a: flat(0), b: flat(100), c: flat(200), far: flat(900) };
	const crossed = crossedEdges({ from: { x: 200, y: -50 }, to: { x: 200, y: 250 } }, routes);
	assert.deepEqual(crossed.edges, ["a", "b", "c"]);
	near(crossed.at.x, 200);
	near(crossed.at.y, 100);
	assert.deepEqual(crossed.crossings, { a: 0, b: 0, c: 0 });
});

test("a line crossing nothing finds nothing", () => {
	assert.equal(crossedEdges({ from: { x: 0, y: 500 }, to: { x: 400, y: 500 } }, { a: flat(0) }), null);
});

test("an edge is crossed on the stretch the line meets, which is where its new tie goes in the list", () => {
	const route = [{ x: 0, y: 0 }, { x: 200, y: 0, dir: { x: 1, y: 0 } }, { x: 400, y: 0 }];
	const early = crossedEdges({ from: { x: 50, y: -50 }, to: { x: 50, y: 50 } }, { a: route });
	const late = crossedEdges({ from: { x: 350, y: -50 }, to: { x: 350, y: 50 } }, { a: route });
	assert.equal(early.crossings.a, 0);
	assert.equal(late.crossings.a, 1);
});

test("an edge crossed twice counts once, at the first crossing along the line", () => {
	const loop = [{ x: 0, y: 0 }, { x: 400, y: 0 }];
	const crossed = crossedEdges({ from: { x: 100, y: -10 }, to: { x: 100, y: 10 } }, { a: loop, b: loop });
	assert.deepEqual(crossed.edges, ["a", "b"]);
});
