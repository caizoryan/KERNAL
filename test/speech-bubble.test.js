import test from "node:test";
import assert from "node:assert/strict";
import * as bubble from "../components/speech-bubble/speech-bubble.js";
import * as intersections from "../components/intersections/intersections.js";
import { markShapes } from "../core/mark-rings.js";
import { renderSVG } from "../app/renderers/svg.js";

const defaults = Object.fromEntries(Object.entries(bubble.schema).map(([key, field]) => [key, field.default]));
const make = (fields) => {
	const data = { ...defaults, ...fields };
	return bubble.transform(data, data);
};
const ring = (marks) => markShapes(marks, 0.5)[0].rings;
const bounds = (points) => ({
	left: Math.min(...points.map(([x]) => x)),
	right: Math.max(...points.map(([x]) => x)),
	top: Math.min(...points.map(([, y]) => y)),
	bottom: Math.max(...points.map(([, y]) => y)),
});
const close = (a, b, tolerance = 1e-6) => assert.ok(Math.abs(a - b) < tolerance, `${a} ≉ ${b}`);

test("a square bubble pointing down is one outline: the box plus a right-angled tail", () => {
	const { marks } = make({ x: 10, y: 20, width: 100, height: 80, cornerRadius: 0, direction: "down", pointerAt: 0.25, pointerWidth: 20, pointerLength: 30, pointerSkew: -1 });
	const rings = ring(marks);
	assert.equal(rings.length, 1);
	const box = bounds(rings[0]);
	assert.deepEqual(box, { left: 10, right: 110, top: 20, bottom: 130 });
	// Skew -1 puts the tip over the base's left end: (25 - 10) + 10 = x 25 + 10 offset.
	assert.ok(rings[0].some(([x, y]) => x === 25 && y === 130));
});

test("each direction puts the tail outside its side", () => {
	const base = { x: 0, y: 0, width: 100, height: 60, cornerRadius: 10, pointerAt: 0.5, pointerWidth: 20, pointerLength: 25, pointerSkew: 0 };
	const expect = { down: { bottom: 85 }, up: { top: -25 }, left: { left: -25 }, right: { right: 125 } };
	for (const [direction, edge] of Object.entries(expect)) {
		const box = bounds(ring(make({ ...base, direction }).marks)[0]);
		for (const [side, value] of Object.entries(edge)) close(box[side], value);
		// The tip is centred on the side.
		const tip = ring(make({ ...base, direction }).marks)[0].find(([x, y]) => (side(direction) === "x" ? Math.abs(y - 30) < 1e-9 && (x === -25 || x === 125) : Math.abs(x - 50) < 1e-9 && (y === 85 || y === -25)));
		assert.ok(tip, direction);
	}
	function side(direction) { return direction === "left" || direction === "right" ? "x" : "y"; }
});

test("pointerAt and pointerSkew run left to right and top to bottom whatever the direction", () => {
	const base = { x: 0, y: 0, width: 100, height: 100, cornerRadius: 0, pointerAt: 0.2, pointerWidth: 20, pointerLength: 10, pointerSkew: 1 };
	const tip = (direction) => ring(make({ ...base, direction }).marks)[0].find(([x, y]) => x < 0 || x > 100 || y < 0 || y > 100);
	assert.deepEqual(tip("down"), [30, 110]);
	assert.deepEqual(tip("up"), [30, -10]);
	assert.deepEqual(tip("left"), [-10, 30]);
	assert.deepEqual(tip("right"), [110, 30]);
});

test("a fully rounded bubble is a circle whose tail meets the curve", () => {
	const { marks, d } = make({ x: 0, y: 0, width: 100, height: 100, cornerRadius: 999, pointerAt: 0.7, pointerWidth: 20, pointerLength: 30, pointerSkew: 1 });
	assert.match(d, /A50 50 0 0 1/);
	const points = ring(marks)[0];
	for (const [x, y] of points) {
		if (y > 100) continue; // the tail
		if (x === 80 && y > 50) continue; // the tail's upright side, from the curve down
		assert.ok(Math.hypot(x - 50, y - 50) <= 50 + 1e-2, `${x},${y} outside`);
	}
	assert.ok(points.some(([x, y]) => x === 80 && y === 130));
});

test("no pointer when its width or length is zero", () => {
	const box = bounds(ring(make({ x: 0, y: 0, width: 50, height: 40, cornerRadius: 0, pointerLength: 0 }).marks)[0]);
	assert.deepEqual(box, { left: 0, right: 50, top: 0, bottom: 40 });
});

test("bubbles feed intersections, tail included, and render", () => {
	const square = make({ x: 0, y: 0, width: 100, height: 100, cornerRadius: 0, pointerAt: 0.2, pointerWidth: 20, pointerLength: 40, pointerSkew: -1 }).marks;
	const below = make({ x: -20, y: 60, width: 200, height: 120, cornerRadius: 40, pointerLength: 0 }).marks;
	const overlap = intersections.transform({ marks: [square, below], fill: ["gold"] }).marks;
	assert.equal(overlap.length, 1);
	const box = bounds(overlap[0].points.map(({ x, y }) => [x, y]));
	close(box.top, 60);
	close(box.bottom, 140);
	assert.match(renderSVG(square, { width: 200, height: 200 }), /<path /);
});
