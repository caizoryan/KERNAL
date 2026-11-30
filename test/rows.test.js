import { test } from "node:test";
import assert from "node:assert/strict";
import * as rows from "../components/rows.js";

const rect = (width, height) => [{ type: "rect", x: 0, y: 0, width, height }];

test("rows stack down from (x, y) with gap between, left edges on x", () => {
	const placed = rows.layout({ marks: [rect(50, 20), rect(30, 40)], x: 10, y: 5, gap: 8, rowHeight: 0 });
	assert.deepEqual(placed.map(({ left, top, width, height }) => ({ left, top, width, height })), [
		{ left: 10, top: 5, width: 50, height: 20 },
		{ left: 10, top: 33, width: 30, height: 40 },
	]);
	const fixed = rows.layout({ marks: [rect(50, 20), rect(30, 40)], x: 0, y: 0, gap: 0, rowHeight: 100 });
	assert.deepEqual(fixed.map((r) => r.top), [0, 100], "rowHeight above 0 sets every row's height");
});

test("rows is a Container whose transform draws each row as a group", () => {
	assert.equal(rows.container, "marks");
	const { marks, handle } = rows.transform({ marks: [rect(50, 20), rect(30, 40)], x: 0, y: 0, gap: 10, rowHeight: 0 });
	assert.deepEqual(marks.map((m) => [m.type, m.x, m.y]), [["group", 0, 0], ["group", 0, 30]]);
	assert.equal(handle.wireMatrices.length, 2);
});

test("a dragged row lands past each neighbour whose middle it crosses", () => {
	const placed = [0, 110, 220].map((top) => ({ top, height: 100 }));
	assert.equal(rows.dropIndex(placed, 0, 59), 0);
	assert.equal(rows.dropIndex(placed, 0, 111), 1);
	assert.equal(rows.dropIndex(placed, 2, -230), 0);
	assert.deepEqual(rows.moveIndex(3, 0, 2), [1, 2, 0]);
});
