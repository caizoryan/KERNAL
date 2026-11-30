import { test } from "node:test";
import assert from "node:assert/strict";
import { formatPoints, insertPoint, movePoints, nearestOnPolyline, parsePoints, removePoints } from "../core/polygon-edit.js";

const square = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];

test("points parse from SVG text and format rounded", () => {
	assert.deepEqual(parsePoints("0,0 10 5, -2.5e0,.5"), [{ x: 0, y: 0 }, { x: 10, y: 5 }, { x: -2.5, y: 0.5 }]);
	assert.equal(formatPoints([{ x: 1.23456, y: 2 }, { x: 0, y: -0.0004 }]), "1.235,2 0,0");
});

test("the nearest point lies on an edge; a closed list has its closing edge too", () => {
	const hit = nearestOnPolyline(square, false, { x: 5, y: 3 });
	assert.deepEqual([hit.index, hit.t, hit.x, hit.y, hit.distance], [0, 0.5, 5, 0, 3]);
	assert.equal(nearestOnPolyline(square, false, { x: -3, y: 5 }).distance > 3, true, "open: no left edge");
	const closed = nearestOnPolyline(square, true, { x: -3, y: 5 });
	assert.deepEqual([closed.index, closed.x, closed.y, closed.distance], [3, 0, 5, 3]);
	assert.equal(nearestOnPolyline([{ x: 0, y: 0 }], true, { x: 1, y: 1 }), null);
});

test("insert, remove and move return new lists", () => {
	assert.deepEqual(insertPoint(square, 1, { x: 10, y: 5 }).map((p) => p.y), [0, 0, 5, 10, 10]);
	assert.deepEqual(removePoints(square, [1, 2], 2).map((p) => p.x), [0, 0]);
	assert.equal(removePoints(square, [0, 1], 3), square, "too few left: unchanged");
	assert.deepEqual(movePoints(square, [0, 0, 2], 1, 2).map((p) => [p.x, p.y]), [[1, 2], [10, 0], [11, 12], [0, 10]]);
});
