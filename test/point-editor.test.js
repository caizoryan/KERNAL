import { test } from "node:test";
import assert from "node:assert/strict";
import { affineOf, openPolyAfter, pathList, polyList, remapSelection } from "../core/point-editor.js";

test("affineOf reads the matrix of an affine point function", () => {
	assert.deepEqual(affineOf((p) => ({ x: 2 * p.x + 10, y: 3 * p.y - 5 })), [2, 0, 0, 3, 10, -5]);
	assert.deepEqual(affineOf((p) => ({ x: -p.y, y: p.x })).map((v) => v + 0), [0, 1, -1, 0, 0, 0]);
});

test("a path lists its anchors and its controls, each control linked to the anchor it pulls on", () => {
	const list = pathList("M0 0C10 0 20 10 30 10L40 10");
	const anchors = list.filter((p) => p.kind === "anchor");
	const controls = list.filter((p) => p.kind === "control");
	assert.equal(anchors.length, 3);
	assert.equal(controls.length, 2);
	assert.deepEqual(controls[0].links, [{ x: 0, y: 0 }]);
	assert.deepEqual(controls[1].links, [{ x: 30, y: 10 }]);
	assert.equal(new Set(list.map((p) => p.key)).size, list.length);
});

test("a polygon lists every point as an anchor", () => {
	assert.deepEqual(polyList([{ x: 1, y: 2 }, { x: 3, y: 4 }]).map((p) => [p.key, p.kind, p.ref]), [["a0", "anchor", 0], ["a1", "anchor", 1]]);
});

test("opening a polygon after a point starts at the next one and ends on that point", () => {
	const points = [0, 1, 2, 3].map((x) => ({ x, y: 0 }));
	assert.deepEqual(openPolyAfter(points, 1).map((p) => p.x), [2, 3, 0, 1]);
});

test("a selection follows its points to where they stand after an edit", () => {
	const before = pathList("M0 0L10 0L20 0");
	const after = pathList("M0 0L5 0L10 0L20 0");
	const selected = new Set([before.find((p) => p.x === 10).key]);
	const now = remapSelection(selected, before, after);
	assert.deepEqual([...now].map((key) => after.find((p) => p.key === key).x), [10]);
	assert.equal(remapSelection(new Set(["a9:9"]), before, after).size, 0);
});
