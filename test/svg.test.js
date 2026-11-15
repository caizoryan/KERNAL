import { test } from "node:test";
import assert from "node:assert/strict";
import * as svg from "../components/svg.js";

const close = (actual, expected) => Object.entries(expected).forEach(([key, value]) => assert.ok(Math.abs(actual[key] - value) < 1e-9, `${key}: ${actual[key]} ≠ ${value}`));

test("the aspect comes from the viewBox, else width and height, else square", () => {
	assert.equal(svg.svgAspect('<svg viewBox="0 0 200 50" width="10" height="10"></svg>'), 0.25);
	assert.equal(svg.svgAspect("<svg width='40px' height='20px'></svg>"), 0.5);
	assert.equal(svg.svgAspect("<svg></svg>"), 1);
	assert.equal(svg.svgAspect("not an svg"), 1);
});

test("the mark is the drawing's vector marks, its viewBox fitted to the box and turned about its centre", () => {
	const out = svg.transform({ svg: '<svg viewBox="10 0 100 50"><rect x="10" y="0" width="100" height="50" fill="red"/></svg>', x: 10, y: 20, width: 80, rotation: 30 });
	assert.equal(out.height, 40);
	const [outer] = out.marks;
	assert.deepEqual({ ...outer, marks: undefined }, { type: "group", x: 10, y: 20, rotation: 30, originX: 40, originY: 20, marks: undefined });
	assert.deepEqual(outer.marks, [{ type: "group", matrix: [0.8, 0, 0, 0.8, -8, -0], marks: [{ type: "rect", x: 10, y: 0, width: 100, height: 50, fill: "red", stroke: null, strokeWeight: 1 }] }]);
	assert.deepEqual(svg.transform({ svg: "", x: 0, y: 0, width: 10 }).marks, []);
});

test("the handle hits the turned box", () => {
	const fields = { x: 0, y: 0, width: 100, height: 20, rotation: 90 };
	// Turned a quarter about (50, 10), the box spans x 40–60 and y −40–60.
	assert.ok(svg.onBox(fields, { x: 50, y: -35 }));
	assert.ok(!svg.onBox(fields, { x: 5, y: 10 }));
});

test("a corner grip scales about the opposite corner, aspect kept", () => {
	const fields = { x: 0, y: 0, width: 100, height: 50, rotation: 0 };
	close(svg.scaledSvg(fields, "se", 100, 50, []), { width: 200, x: 0, y: 0 });
	close(svg.scaledSvg(fields, "nw", 50, 25, []), { width: 50, x: 50, y: 25 });
	close(svg.scaledSvg(fields, "e", 20, 999, []), { width: 120, x: 0, y: -5 });
});

test("a turned box scales along its own axes and keeps the opposite corner still", () => {
	const fields = { x: 0, y: 0, width: 100, height: 50, rotation: 90 };
	// Turned a quarter, the east grip points down: dragging down 100 doubles it, the west edge's middle (50, -25) held.
	const out = svg.scaledSvg(fields, "e", 0, 100, []);
	close(out, { width: 200 });
	const centre = { x: out.x + 100, y: out.y + 50 };
	close({ x: centre.x, y: centre.y - 100 }, { x: 50, y: -25 });
});

test("wired fields are left alone", () => {
	const fields = { x: 0, y: 0, width: 100, height: 50, rotation: 0 };
	assert.deepEqual(svg.scaledSvg(fields, "se", 10, 10, ["width"]), {});
	assert.deepEqual(Object.keys(svg.scaledSvg(fields, "nw", 10, 10, ["x"])), ["width"]);
	assert.deepEqual(svg.turnedSvg(fields, { x: 50, y: -20 }, 10, 0, ["rotation"]), {});
});

test("the rotate dot turns about the centre", () => {
	const fields = { x: 0, y: 0, width: 100, height: 50, rotation: 10 };
	// From straight above the centre (50, 25) round to its right: a quarter turn clockwise.
	close(svg.turnedSvg(fields, { x: 50, y: -25 }, 50, 50, []), { rotation: 100 });
});
