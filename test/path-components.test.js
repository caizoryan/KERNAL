import { test } from "node:test";
import assert from "node:assert/strict";
import { markBounds, pathPoints } from "../core/handles.js";
import * as path from "../components/path/path.js";
import * as clip from "../components/clip.js";
import * as grid from "../components/grid.js";

test("a path's box covers its absolute and relative points, moved by (x, y)", () => {
	assert.deepEqual(pathPoints("M0 100A100 100 0 0 1 100 0h20v30z"), [
		{ x: 0, y: 100 },
		{ x: 100, y: 0 },
		{ x: 120, y: 0 },
		{ x: 120, y: 30 },
	]);
	assert.deepEqual(markBounds({ type: "path", d: "M0 100A100 100 0 0 1 100 0h20v30z", x: 5, y: -5 }), { left: 5, top: -5, right: 125, bottom: 95 });
});

test("the path component emits one path mark with its caps and joins", () => {
	const { marks } = path.transform({ d: "M0 0L10 0", x: 1, y: 2, fill: null, stroke: "black", strokeWeight: 3 }, { lineCap: "round", lineJoin: "bevel" });
	assert.deepEqual(marks, [{ type: "path", d: "M0 0L10 0", x: 1, y: 2, fill: null, stroke: "black", strokeWeight: 3, lineCap: "round", lineJoin: "bevel" }]);
});

test("clip wraps its marks in a group clipped by the mask's marks", () => {
	const mask = [{ type: "circle", x: 0, y: 0, radius: 5 }];
	const inner = [{ type: "rect", x: 0, y: 0, width: 10, height: 10 }];
	assert.deepEqual(clip.transform({ marks: [inner], mask: [mask] }).marks, [{ type: "group", x: 0, y: 0, clip: mask, marks: inner }]);
});

test("a grid draws inner lines spacing apart, leaving its edges out", () => {
	const [mark] = grid.transform({ x: 0, y: 0, width: 25, height: 20, spacing: 10, strokeWeight: 1, stroke: "blue" }).marks;
	assert.equal(mark.d, "M10 0v20M20 0v20M0 10h25");
});
