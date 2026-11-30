import { test } from "node:test";
import assert from "node:assert/strict";
import {
	absoluteSegments,
	appendToPath,
	closeSubpath,
	formatSegments,
	moveControl,
	movePathPoint,
	movePathPoints,
	nearestOnPath,
	openSubpath,
	pathAnchors,
	pathHandles,
	removePathPoints,
	scalePath,
	splitPathAt,
	toggleSmooth,
} from "../core/path-edit.js";
import { resizedPath } from "../components/path/path.js";

test("a path is made absolute: H and V become L, S and T spell out their reflections", () => {
	assert.equal(formatSegments(absoluteSegments("m10 10h20v5l-5 5z")), "M10 10L30 10L30 15L25 20Z");
	assert.equal(formatSegments(absoluteSegments("M0 0C0 10 10 10 10 0S20 -10 20 0")), "M0 0C0 10 10 10 10 0C10 -10 20 -10 20 0");
	assert.equal(formatSegments(absoluteSegments("M0 0Q5 10 10 0T20 0")), "M0 0Q5 10 10 0Q15 -10 20 0");
	assert.equal(formatSegments(absoluteSegments("M0 100A100 100 0 0 1 100 0")), "M0 100A100 100 0 0 1 100 0");
});

test("anchors are segment ends and controls are curve handles; arcs have only their end", () => {
	assert.deepEqual(
		pathHandles("M0 0C1 2 3 4 5 6A1 1 0 0 1 7 8").map(({ kind, x, y }) => [kind, x, y]),
		[["anchor", 0, 0], ["control", 1, 2], ["control", 3, 4], ["anchor", 5, 6], ["anchor", 7, 8]],
	);
});

test("moving a point leaves the points after it where they were, even in a relative path", () => {
	const [, second] = pathHandles("m0 0l10 0l10 0");
	assert.equal(movePathPoint("m0 0l10 0l10 0", second, 0, 5), "M0 0L10 5L20 0");
});

test("moving a curve's anchor carries the control points touching it", () => {
	const d = "M0 0C0 10 10 10 10 0C10 -10 20 -10 20 0";
	const anchor = pathHandles(d).find((h) => h.kind === "anchor" && h.x === 10);
	assert.equal(movePathPoint(d, anchor, 1, 1), "M0 0C0 10 11 11 11 1C11 -9 20 -10 20 0");
});

test("scaling a path carries every point about a fixed one, and stretches an arc's radii", () => {
	assert.equal(scalePath("M0 0L10 0C10 5 5 10 0 10Z", 2, 3, 0, 0), "M0 0L20 0C20 15 10 30 0 30Z");
	assert.equal(scalePath("m10 10h10", 2, 1, 10, 0), "M10 10L30 10", "relative and H are written absolute");
	assert.equal(scalePath("M0 100A100 100 0 0 1 100 0", 0.5, 2, 0, 0), "M0 200A50 200 0 0 1 50 0");
	assert.equal(scalePath("M0 0A10 10 0 0 1 20 0", -1, 1, 10, 0), "M20 0A10 10 0 0 0 0 0", "a flip reverses the sweep");
});

test("a path's grips resize it: the held side follows the drag, the opposite one stays", () => {
	const origin = { d: "M0 0L100 0L100 50L0 50Z", x: 10, y: 20 };
	// East: right edge from 110 to 160, the left edge stays at x = 10 (0 in the path's own points).
	assert.deepEqual(resizedPath(origin, "e", 50, 999, []), { d: "M0 0L150 0L150 50L0 50Z" });
	// West, dragged right 50: the left edge moves in, the right one stays at 100.
	assert.deepEqual(resizedPath(origin, "w", 50, 0, []), { d: "M50 0L100 0L100 50L50 50Z" });
	// A corner scales both ways about the opposite corner.
	assert.deepEqual(resizedPath(origin, "se", 100, 50, []), { d: "M0 0L200 0L200 100L0 100Z" });
	// ⇧ on a side grip keeps the proportions, about the middle of the other axis.
	assert.deepEqual(resizedPath(origin, "e", 100, 0, [], true), { d: "M0 -25L200 -25L200 75L0 75Z" });
	// A side stops a point short of its opposite rather than collapsing or flipping.
	assert.deepEqual(resizedPath(origin, "e", -500, 0, []), { d: "M0 0L1 0L1 50L0 50Z" });
	assert.deepEqual(resizedPath(origin, "e", 50, 0, ["d"]), {}, "a wired d is left alone");
	assert.deepEqual(resizedPath(origin, "e", 0, 0, []), {});
});

const anchorAt = (d, x, y) => pathAnchors(d).find((a) => a.x === x && a.y === y);
const onPath = (d, p, tolerance = 0.01) => nearestOnPath(d, p).distance < tolerance;

test("anchors carry their subpath, ends, closed and smooth", () => {
	const anchors = pathAnchors("M0 0L10 0L10 10Z M20 20C20 25 30 25 30 20C30 15 40 15 40 20");
	assert.deepEqual(anchors.map((a) => [a.subpath, a.first, a.last, a.closed]), [
		[0, true, false, true], [0, false, false, true], [0, false, true, true],
		[1, true, false, false], [1, false, false, false], [1, false, true, false],
	]);
	assert.deepEqual(anchors.map((a) => a.smooth), [false, false, false, false, true, false]);
	assert.deepEqual(pathAnchors("M0 0L10 0L0 0Z").map((a) => [a.x, a.y]), [[0, 0], [10, 0]], "a return to the start is the start");
});

test("the nearest point is found on lines, curves, arcs and a Z's closing line", () => {
	const line = nearestOnPath("M0 0L10 0", { x: 4, y: 3 });
	assert.deepEqual([line.segment, line.t, line.x, line.y, line.distance], [1, 0.4, 4, 0, 3]);
	assert.equal(nearestOnPath("M0 0L10 0L10 10Z", { x: 4, y: 5 }).segment, 3, "the closing line");
	const curve = nearestOnPath("M0 0C0 10 10 10 10 0", { x: 5, y: 20 });
	assert.ok(Math.abs(curve.x - 5) < 0.01 && Math.abs(curve.y - 7.5) < 0.01);
	const arc = nearestOnPath("M10 0A10 10 0 0 1 0 10", { x: 20, y: 20 });
	assert.ok(Math.abs(arc.x - 7.071) < 0.01 && Math.abs(arc.y - 7.071) < 0.01);
	assert.equal(nearestOnPath("M5 5", { x: 0, y: 0 }), null);
});

test("splitting keeps the shape: line, cubic, quad, arc, and a closing line", () => {
	assert.equal(splitPathAt("M0 0L10 0", 1, 0.25), "M0 0L2.5 0L10 0");
	const cubic = "M0 0C0 10 10 10 10 0";
	const split = splitPathAt(cubic, 1, 0.3);
	assert.equal(absoluteSegments(split).length, 3);
	for (let t = 0; t <= 1; t += 0.1) {
		const u = 1 - t;
		assert.ok(onPath(split, { x: 3 * u * t * t * 10 + t ** 3 * 10 + 3 * u * u * t * 0 + 3 * u * t * t * 0, y: 3 * u * u * t * 10 + 3 * u * t * t * 10 }), `cubic t=${t}`);
	}
	const quad = splitPathAt("M0 0Q5 10 10 0", 1, 0.5);
	assert.equal(quad, "M0 0Q2.5 5 5 5Q7.5 5 10 0");
	const arc = splitPathAt("M10 0A10 10 0 0 1 0 10", 1, 0.5);
	assert.equal(absoluteSegments(arc).length, 3);
	for (let a = 0; a <= Math.PI / 2 + 1e-9; a += Math.PI / 20) assert.ok(onPath(arc, { x: 10 * Math.cos(a), y: 10 * Math.sin(a) }, 0.02), `arc a=${a}`);
	const big = absoluteSegments(splitPathAt("M10 0A10 10 0 1 1 0 -10", 1, 0.9));
	assert.deepEqual([big[1].args[3], big[2].args[3]], [1, 0], "large-arc flags follow each half");
	assert.equal(splitPathAt("M0 0L10 0L10 10Z", 3, 0.5), "M0 0L10 0L10 10L5 5Z");
});

test("removing an anchor joins its neighbours; a start passes the M on", () => {
	assert.equal(removePathPoints("M0 0L10 0L10 10L0 10", [anchorAt("M0 0L10 0L10 10L0 10", 10, 0)]), "M0 0L10 10L0 10");
	const d = "M0 0L10 0L10 10L0 10Z";
	assert.equal(removePathPoints(d, [anchorAt(d, 0, 10)]), "M0 0L10 0L10 10Z");
	assert.equal(removePathPoints(d, [anchorAt(d, 0, 0)]), "M10 0L10 10L0 10Z", "closed: the new start closes the loop");
	assert.equal(removePathPoints("M0 0L10 0L10 10L0 10", [anchorAt("M0 0L10 0L10 10L0 10", 10, 10), anchorAt("M0 0L10 0L10 10L0 10", 0, 10)]), "M0 0L10 0");
});

test("removing an anchor takes its control points with it", () => {
	const d = "M0 0C0 5 5 10 10 10C15 10 20 5 20 0";
	assert.equal(removePathPoints(d, [anchorAt(d, 10, 10)]), "M0 0C0 0 20 5 20 0");
});

test("a subpath left with fewer than two anchors is dropped", () => {
	const d = "M0 0L10 0 M20 20L30 20L40 20";
	assert.equal(removePathPoints(d, [anchorAt(d, 10, 0)]), "M20 20L30 20L40 20");
	assert.equal(removePathPoints("M0 0L10 0L10 10Z", pathAnchors("M0 0L10 0L10 10Z").slice(0, 2)), "");
});

test("moving many points moves each once, anchors with their controls", () => {
	const d = "M0 0C0 10 10 10 10 0C10 -10 20 -10 20 0";
	const anchors = pathAnchors(d);
	const control = pathHandles(d).find((h) => h.kind === "control" && h.y === 10 && h.x === 10);
	assert.equal(movePathPoints(d, [anchors[1], control, anchors[1]], 1, 1), "M0 0C0 10 11 11 11 1C11 -9 20 -10 20 0");
	assert.equal(movePathPoints("M0 0L10 0L10 10Z", pathAnchors("M0 0L10 0L10 10Z"), 5, 5), "M5 5L15 5L15 15Z");
	const closed = "M0 0C0 5 5 10 10 10C5 0 0 0 0 0Z";
	assert.equal(movePathPoints(closed, [pathAnchors(closed)[0]], 1, 0), "M1 0C1 5 5 10 10 10C5 0 1 0 1 0Z", "the start of a closed loop moves its return too");
});

test("moving a control with mirror turns the opposite control, keeping its length", () => {
	const d = "M0 0C0 10 10 10 10 0C10 -10 20 -10 20 0";
	const c2 = pathHandles(d).find((h) => h.kind === "control" && h.x === 10 && h.y === 10);
	assert.equal(moveControl(d, c2, 0, 5), "M0 0C0 10 10 15 10 0C10 -10 20 -10 20 0", "no mirror: only the control moves");
	const mirrored = absoluteSegments(moveControl(d, c2, 0, 10, { mirror: true }));
	assert.deepEqual(mirrored[1].args.slice(2, 4), [10, 20]);
	assert.deepEqual(mirrored[2].args.slice(0, 2), [10, -10], "out control swings round to stay opposite");
	const moved = absoluteSegments(moveControl(d, c2, 5, 0, { mirror: true }));
	const [ix, iy] = [moved[1].args[2] - 10, moved[1].args[3] - 0];
	const [ox, oy] = [moved[2].args[0] - 10, moved[2].args[1] - 0];
	assert.ok(Math.abs(ix * oy - iy * ox) < 1e-2, "still collinear");
	assert.ok(Math.abs(Math.hypot(ox, oy) - 10) < 0.01, "length kept");
	const corner = "M0 0C0 10 10 10 10 0C20 -10 20 -10 20 0";
	const unmirrored = moveControl(corner, pathHandles(corner).find((h) => h.x === 10 && h.y === 10), 5, 0, { mirror: true });
	assert.equal(unmirrored, "M0 0C0 10 15 10 10 0C20 -10 20 -10 20 0", "a corner anchor does not mirror");
});

test("corner to smooth and back is a round trip", () => {
	const d = "M0 0L10 0L10 10";
	const smooth = toggleSmooth(d, anchorAt(d, 10, 0));
	assert.ok(pathAnchors(smooth).find((a) => a.x === 10 && a.y === 0).smooth);
	const [, c1, c2] = absoluteSegments(smooth);
	assert.ok(Math.abs(c1.args[2] - 10 + (c2.args[0] - 10)) < 0.01, "controls opposite about the anchor");
	assert.equal(toggleSmooth(smooth, anchorAt(smooth, 10, 0)), d);
});

test("smoothing the ends of an open subpath does nothing; a closed start has both neighbours", () => {
	const d = "M0 0L10 0L10 10";
	assert.equal(toggleSmooth(d, anchorAt(d, 0, 0)), d);
	const closed = "M0 0L10 0L10 10Z";
	const smooth = toggleSmooth(closed, anchorAt(closed, 0, 0));
	assert.ok(pathAnchors(smooth).find((a) => a.x === 0 && a.y === 0).smooth);
	assert.equal(pathAnchors(smooth).length, 3);
	const back = toggleSmooth(smooth, anchorAt(smooth, 0, 0));
	assert.equal(back, "M0 0L10 0L10 10L0 0Z");
});

test("closing and opening a subpath", () => {
	const open = "M0 0L10 0L10 10";
	assert.equal(closeSubpath(open, anchorAt(open, 0, 0)), "M0 0L10 0L10 10Z");
	const closed = closeSubpath(open, anchorAt(open, 10, 10));
	assert.equal(closeSubpath(closed, anchorAt(closed, 0, 0)), closed, "already closed");
	assert.equal(openSubpath(closed, anchorAt(closed, 10, 10)), "M0 0L10 0L10 10", "cut at the closing line");
	assert.equal(openSubpath(closed, anchorAt(closed, 10, 0)), "M10 10L0 0L10 0", "starts after the anchor, ends at it");
	assert.equal(openSubpath(open, anchorAt(open, 0, 0)), open, "open stays open");
	const curve = "M0 0C0 5 5 10 10 10C5 0 0 0 0 0Z";
	assert.equal(openSubpath(curve, anchorAt(curve, 0, 0)), "M10 10C5 0 0 0 0 0");
});

test("the pen appends at an end, reverses from the start, and starts new subpaths", () => {
	const open = "M0 0L10 0";
	assert.equal(appendToPath(open, { x: 10, y: 10 }, { from: anchorAt(open, 10, 0) }), "M0 0L10 0L10 10");
	assert.equal(appendToPath(open, { x: -5, y: 0 }, { from: anchorAt(open, 0, 0) }), "M10 0L0 0L-5 0", "from the first anchor: reversed");
	assert.equal(appendToPath(open, { x: 20, y: 20 }), "M0 0L10 0M20 20");
	assert.equal(appendToPath("", { x: 1, y: 2 }), "M1 2");
	assert.equal(appendToPath(open, { x: 10, y: 10 }, { from: anchorAt(open, 10, 0), control: { x: 10, y: 15 } }), "M0 0L10 0C10 0 10 5 10 10", "drag: second control mirrors the dragged one");
	const closed = "M0 0L10 0L10 10Z";
	assert.equal(appendToPath(closed, { x: 1, y: 1 }, { from: anchorAt(closed, 10, 10) }), closed, "a closed subpath has no end to extend");
	const arc = "M0 0A5 5 0 0 1 10 0";
	assert.equal(appendToPath(arc, { x: 0, y: 0 }, { from: anchorAt(arc, 0, 0) }), "M10 0A5 5 0 0 0 0 0L0 0", "reversing flips an arc's sweep");
});
