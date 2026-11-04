import { test } from "node:test";
import assert from "node:assert/strict";
import * as drawLine from "../components/draw-line/draw-line.js";
import { simplify, strokePath, strokesPath } from "../components/draw-line/draw-line-geometry.js";
import { absoluteSegments } from "../core/path-edit.js";

test("thinning drops the points that lie on the line and keeps the corners", () => {
	const wobbly = [{ x: 0, y: 0 }, { x: 50, y: 0.5 }, { x: 100, y: 0 }, { x: 100, y: 50 }, { x: 100.4, y: 100 }];
	assert.deepEqual(simplify(wobbly, 2), [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100.4, y: 100 }]);
	assert.deepEqual(simplify(wobbly, 0), wobbly);
	assert.equal(simplify([{ x: 1, y: 1 }, { x: 2, y: 2 }], 5).length, 2);
});

test("a stroke becomes lines or a curve through its points", () => {
	const corner = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }];
	assert.equal(strokePath(corner, { smoothing: "lines", tolerance: 1 }), "M0 0 L100 0 L100 100");
	const curve = strokePath(corner, { smoothing: "curves", tolerance: 1 });
	const segments = absoluteSegments(curve);
	assert.deepEqual(segments.map((s) => s.command), ["M", "C", "C"]);
	// It passes through every kept point, ending on the last.
	assert.deepEqual(segments[1].args.slice(4), [100, 0]);
	assert.deepEqual(segments[2].args.slice(4), [100, 100]);
	// Two points are a straight line either way; one is nothing.
	assert.equal(strokePath([{ x: 0, y: 0 }, { x: 10, y: 5 }]), "M0 0 L10 5");
	assert.equal(strokePath([{ x: 0, y: 0 }]), "");
});

test("each stroke is its own subpath, numbers to a tenth", () => {
	const d = strokesPath([[{ x: 0.04, y: 1.26 }, { x: 10, y: 10 }], [{ x: 20, y: 20 }], [{ x: 30, y: 30 }, { x: 40, y: 30 }]], { smoothing: "lines" });
	assert.equal(d, "M0 1.3 L10 10 M30 30 L40 30");
	assert.equal(strokesPath([], {}), "");
});

test("the node outputs the drawing's d and a path mark of it", () => {
	const data = Object.fromEntries(Object.entries(drawLine.schema).map(([key, field]) => [key, field.default]));
	const strokes = [[{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }]];
	const outputs = drawLine.transform({ ...data, strokes, smoothing: "lines" }, { ...data, strokes });
	assert.equal(outputs.d, "M0 0 L100 0 L100 100");
	assert.equal(outputs.marks[0].type, "path");
	assert.equal(outputs.marks[0].d, outputs.d);
	assert.equal(drawLine.transform(data, data).d, "");
});
