import { test } from "node:test";
import assert from "node:assert/strict";
import { absoluteSegments, formatSegments, movePathPoint, pathHandles, scalePath } from "../core/path-edit.js";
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
