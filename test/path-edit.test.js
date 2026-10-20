import { test } from "node:test";
import assert from "node:assert/strict";
import { absoluteSegments, formatSegments, movePathPoint, pathHandles } from "../core/path-edit.js";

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
