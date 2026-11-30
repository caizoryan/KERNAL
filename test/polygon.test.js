import { test } from "node:test";
import assert from "node:assert/strict";
import * as polygon from "../components/polygon/polygon.js";
import { resizedPolygon } from "../components/polygon/polygon.js";
import { markBounds } from "../core/handles.js";

const inputs = { points: "0,0 100,0 100,50", x: 10, y: 20, fill: "red", stroke: null, strokeWeight: 2 };

test("the polygon component emits one polygon mark, its points moved by x and y", () => {
	const { marks } = polygon.transform(inputs, { lineJoin: "round" });
	assert.deepEqual(marks, [{ type: "polygon", points: [{ x: 10, y: 20 }, { x: 110, y: 20 }, { x: 110, y: 70 }], fill: "red", stroke: null, strokeWeight: 2, lineJoin: "round" }]);
});

test("the default is a triangle with a fill", () => {
	assert.equal(polygon.schema.points.default, "0,100 50,0 100,100");
	assert.ok(polygon.schema.fill.default);
});

test("dragging the east grip scales the points about the west side, leaving x and y", () => {
	const out = resizedPolygon(inputs, "e", 100, 0, []);
	assert.equal(out.points, "0,0 200,0 200,50");
	assert.equal(markBounds({ type: "polygon", points: polygon.placedPoints({ ...inputs, ...out }) }).left, 10);
});

test("shift keeps the proportions at a corner", () => {
	assert.equal(resizedPolygon(inputs, "se", 100, 0, [], true).points, "0,0 150,0 150,75");
});

test("a side never gets nearer than one point to its opposite", () => {
	const { points } = resizedPolygon(inputs, "e", -500, 0, []);
	assert.equal(points, "0,0 1,0 1,50");
});

test("a wired points field is left alone", () => {
	assert.deepEqual(resizedPolygon(inputs, "e", 100, 0, ["points"]), {});
});

test("moving changes x and y, except wired ones", () => {
	const { handle } = polygon.transform(inputs);
	assert.deepEqual(handle.move({ x: 10, y: 20 }, 5, 6, []), { x: 15, y: 26 });
	assert.deepEqual(handle.move({ x: 10, y: 20 }, 5, 6, ["x"]), { y: 26 });
});

test("a turned polygon's points turn about the centre of their box", () => {
	const pts = polygon.placedPoints({ points: "0,0 100,0 100,100 0,100", x: 10, y: 0, rotation: 90 });
	const r = (p) => ({ x: Math.round(p.x), y: Math.round(p.y) });
	assert.deepEqual(pts.map(r), [{ x: 110, y: 0 }, { x: 110, y: 100 }, { x: 10, y: 100 }, { x: 10, y: 0 }]);
});

test("resizing a turned polygon keeps its held side where it was", () => {
	const origin = { points: "0,0 100,0 100,50 0,50", x: 0, y: 0, rotation: 90 };
	const before = polygon.placedPoints(origin);
	// The polygon's own east is the Frame's south when turned 90°: drag down 50.
	const out = polygon.resizedTurnedPolygon(origin, "e", 0, 50, []);
	const after = polygon.placedPoints({ ...origin, ...out });
	const near = (a, b) => assert.ok(Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6, `${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
	near(after[0], before[0]); // the west side (first and last points) stays
	near(after[3], before[3]);
});

test("moving one point of a turned polygon leaves the others in place", () => {
	const origin = { points: "0,0 100,0 50,80", x: 20, y: 30, rotation: 30 };
	const before = polygon.placedPoints(origin);
	const points = "0,0 100,0 50,200";
	const after = polygon.placedPoints({ ...origin, points, ...polygon.heldXY(origin, points) });
	for (const i of [0, 1]) assert.ok(Math.hypot(after[i].x - before[i].x, after[i].y - before[i].y) < 1e-6);
});

test("the rotate dot turns about the pivot; a wired rotation is left alone", () => {
	const origin = { points: "0,0 100,0 100,100 0,100", x: 0, y: 0, rotation: 0 };
	const out = polygon.turnedPolygon(origin, { x: 50, y: -20 }, 70, 70, []);
	assert.equal(Math.round(out.rotation), 90);
	assert.deepEqual(polygon.turnedPolygon(origin, { x: 50, y: -20 }, 70, 70, ["rotation"]), {});
});
