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

// ---- chains
import { crossedEdges as crossedOn } from "../core/ties.js";
import { tieEdges } from "../core/edits.js";
import { applyTransaction } from "./support/frozen-operations.js";

const chainDoc = () => ({
	nodes: {},
	edges: {
		a: { from: { node: "p", output: "o" }, to: { node: "q", input: "i" } },
		b: { from: { node: "p", output: "o" }, to: { node: "q", input: "i" } },
	},
});
const chainEnds = { a: { from: { x: 0, y: 0 }, to: { x: 800, y: 20 } }, b: { from: { x: 0, y: 60 }, to: { x: 800, y: 80 } } };
const layoutOf = (doc) => tieLayout({ ties: doc.ties, edges: doc.edges, ends: chainEnds });
const lineAt = (x) => ({ from: { x, y: -100 }, to: { x, y: 200 } });

test("tying a bundle twice draws a parallel run between the two bars", () => {
	let doc = chainDoc();
	let crossed = crossedOn(lineAt(200), layoutOf({ ...doc, ties: {} }).routes);
	doc = applyTransaction(doc, tieEdges(doc, crossed.edges, { id: "t1", x: 200, y: 40, crossings: crossed.crossings }));
	crossed = crossedOn(lineAt(600), layoutOf(doc).routes);
	assert.deepEqual(crossed.crossings, { a: 1, b: 1 }, "crossed on the stretch after t1");
	doc = applyTransaction(doc, tieEdges(doc, crossed.edges, { id: "t2", x: 600, y: 50, crossings: crossed.crossings }));

	assert.deepEqual(doc.edges.a.ties, ["t1", "t2"]);
	assert.deepEqual(doc.edges.b.ties, ["t1", "t2"]);
	const { routes, ties } = layoutOf(doc);
	assert.deepEqual(routes.a.length, 4);
	// the run between the bars: both ends of each edge's stretch keep the same direction, and the edges stay one pitch apart
	const [a1, a2, b1, b2] = [routes.a[1], routes.a[2], routes.b[1], routes.b[2]];
	assert.deepEqual(a1.dir, b1.dir);
	assert.deepEqual(a2.dir, b2.dir);
	near(Math.hypot(a1.x - b1.x, a1.y - b1.y), 6);
	near(Math.hypot(a2.x - b2.x, a2.y - b2.y), 6);
	assert.deepEqual(ties.t1.edges, ties.t2.edges, "same order through the chain");
});

test("a tie drawn before an existing tie goes first in each edge's list", () => {
	let doc = chainDoc();
	doc = applyTransaction(doc, tieEdges(doc, ["a", "b"], { id: "t2", x: 600, y: 50, crossings: {} }));
	const crossed = crossedOn(lineAt(200), layoutOf(doc).routes);
	assert.deepEqual(crossed.crossings, { a: 0, b: 0 });
	doc = applyTransaction(doc, tieEdges(doc, crossed.edges, { id: "t1", x: 200, y: 40, crossings: crossed.crossings }));
	assert.deepEqual(doc.edges.a.ties, ["t1", "t2"]);
	assert.deepEqual(doc.edges.b.ties, ["t1", "t2"]);
});

test("a tie drawn between two ties lands between them, only on the edges crossed", () => {
	let doc = chainDoc();
	doc = applyTransaction(doc, tieEdges(doc, ["a", "b"], { id: "t1", x: 100, y: 40, crossings: {} }));
	doc = applyTransaction(doc, tieEdges(doc, ["a", "b"], { id: "t3", x: 700, y: 50, crossings: {} }));
	const crossed = crossedOn({ from: { x: 400, y: -100 }, to: { x: 400, y: 45 } }, layoutOf(doc).routes);
	assert.deepEqual(crossed.edges, ["a"]);
	doc = applyTransaction(doc, tieEdges(doc, crossed.edges, { id: "t2", x: 400, y: 20, crossings: crossed.crossings }));
	assert.deepEqual(doc.edges.a.ties, ["t1", "t2", "t3"]);
	assert.deepEqual(doc.edges.b.ties, ["t1", "t3"]);
});

test("edges keep the order they had at the first tie through every later tie", () => {
	let doc = chainDoc();
	doc = applyTransaction(doc, tieEdges(doc, ["a", "b"], { id: "t1", x: 200, y: 40, crossings: {} }));
	doc = applyTransaction(doc, tieEdges(doc, ["a", "b"], { id: "t2", x: 600, y: 10, crossings: { a: 1, b: 1 } }));
	const { ties } = layoutOf(doc);
	assert.deepEqual(ties.t2.edges, ties.t1.edges);
	// the ends are swapped (a enters above b but leaves below it): the second tie still doesn't twist
	const crossing = { a: { from: { x: 0, y: 0 }, to: { x: 800, y: 200 } }, b: { from: { x: 0, y: 60 }, to: { x: 800, y: 0 } } };
	const twisted = tieLayout({ ties: doc.ties, edges: doc.edges, ends: crossing }).ties;
	assert.deepEqual(twisted.t2.edges, twisted.t1.edges);
});

test("paddedBar pushes each end of a bar out along the axis", async () => {
	const { paddedBar } = await import("../core/ties.js");
	const tie = { bar: [{ x: 0, y: -3 }, { x: 0, y: 3 }], axis: { x: 0, y: 1 } };
	assert.deepEqual(paddedBar(tie, 6), [{ x: 0, y: -9 }, { x: 0, y: 9 }]);
});

test("an orthogonal route of two ports runs out, across at the midpoint, and in", () => {
	const path = routePath([{ x: 0, y: 0 }, { x: 200, y: 100 }], "orthogonal");
	assert.match(path, /^M 0 0 /);
	assert.match(path, / L 200 100$/);
	assert.doesNotMatch(path, / C /);
	// halfway along the polyline (0,0)→(100,0)→(100,100)→(200,100) is its middle run
	assert.deepEqual(routeAt([{ x: 0, y: 0 }, { x: 200, y: 100 }], 0.5, "orthogonal"), { x: 100, y: 50 });
});

test("an orthogonal route to an input behind its output loops above both", () => {
	const points = routePoints([{ x: 200, y: 0 }, { x: 0, y: 50 }], 48, "orthogonal");
	assert.ok(Math.min(...points.map((p) => p.y)) < 0);
	assert.deepEqual(points[0], { x: 200, y: 0 });
	assert.deepEqual(points.at(-1), { x: 0, y: 50 });
});

test("lanes and angled draw the same as orthogonal and centred when the edge has no id", () => {
	const route = [{ x: 0, y: 0 }, { x: 200, y: 100 }];
	assert.equal(routePath(route, "lanes"), routePath(route, "orthogonal"));
	assert.deepEqual(routeAt(route, 0.5, "angled"), { x: 100, y: 50 });
});

// The sampled points strictly between the two ends' heights: the middle of a stretch.
const middleOf = (route, shape, id) => routePoints(route, 400, shape, id).filter((p) => p.y > 5 && p.y < 95);

test("lanes moves each edge's middle run by its id, the same every time", () => {
	const route = [{ x: 0, y: 0 }, { x: 300, y: 100 }];
	const lane = (id) => {
		const xs = new Set(middleOf(route, "lanes", id).map((p) => p.x));
		assert.equal(xs.size, 1, "the middle is one vertical run");
		return [...xs][0];
	};
	const lanes = new Set(["a", "b", "c", "d", "e", "f", "g", "h"].map(lane));
	assert.ok(lanes.size > 1, "different ids take different lanes");
	assert.equal(lane("a"), lane("a"));
	// three lanes either side, plus half the difference between the two ends' stubs (up to 3 lanes)
	for (const x of lanes) assert.ok(Math.abs(x - 150) <= 27, `${x} is near the midpoint`);
});

test("angled changes height on one 45° diagonal when there is room", () => {
	const route = [{ x: 0, y: 0 }, { x: 300, y: 100 }];
	const offsets = new Set(middleOf(route, "angled", "edge").map((p) => Math.round((p.x - p.y) * 1e6) / 1e6));
	assert.equal(offsets.size, 1, "every middle point is on the same 45° line");
	assert.doesNotMatch(routePath(route, "angled", "edge"), / C /);
});

test("an angled edge that doubles back still loops above both ends", () => {
	const points = routePoints([{ x: 200, y: 0 }, { x: 0, y: 50 }], 48, "angled", "edge");
	assert.ok(Math.min(...points.map((p) => p.y)) < 0);
	assert.ok(Math.hypot(points.at(-1).x, points.at(-1).y - 50) < 1e-9);
});
