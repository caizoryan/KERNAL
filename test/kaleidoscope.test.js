import { test } from "node:test";
import assert from "node:assert/strict";
import * as kaleidoscope from "../components/kaleidoscope.js";

const defaults = Object.fromEntries(Object.entries(kaleidoscope.schema).map(([key, field]) => [key, field.default]));
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);

// Where a group mark puts a point of its children: rotated and scaled about its origin, then moved.
function place(group, { x, y }) {
	const r = (group.rotation * Math.PI) / 180;
	const px = (x - group.originX) * group.scale * (group.scaleX ?? 1);
	const py = (y - group.originY) * group.scale * (group.scaleY ?? 1);
	return { x: px * Math.cos(r) - py * Math.sin(r) + group.originX + group.x, y: px * Math.sin(r) + py * Math.cos(r) + group.originY + group.y };
}

test("each copy's anchor lands on the ring, turned evenly round the centre", () => {
	const values = { ...defaults, marks: [[{ type: "rect", x: 0, y: 0, width: 10, height: 10 }]], count: 4, radius: 50, centreX: 100, centreY: 100, anchorX: 5, anchorY: 10 };
	const { marks } = kaleidoscope.transform(values, values);
	assert.equal(marks.length, 4);
	assert.deepEqual(marks.map((m) => m.rotation), [0, 90, 180, 270]);
	const anchors = marks.map((m) => place(m, { x: 5, y: 10 }));
	[[100, 50], [150, 100], [100, 150], [50, 100]].forEach(([x, y], i) => {
		close(anchors[i].x, x);
		close(anchors[i].y, y);
	});
	// The marks point away from the centre: the top of the first copy is further out.
	close(place(marks[0], { x: 5, y: 0 }).y, 40);
});

test("alternate copies are mirrored about their anchor", () => {
	const values = { ...defaults, marks: [[{ type: "rect" }]], count: 4 };
	const { marks } = kaleidoscope.transform(values, { ...values, mirror: "alternate" });
	assert.deepEqual(marks.map((m) => m.scaleX), [1, -1, 1, -1]);
	assert.deepEqual(kaleidoscope.transform(values, values).marks.map((m) => m.scaleX), [1, 1, 1, 1]);
});

test("it only lays out: every copy holds the same marks, colours untouched", () => {
	const person = { type: "path", d: "M0 0", fill: "black" };
	const values = { ...defaults, marks: [[person]], count: 3 };
	const { marks } = kaleidoscope.transform(values, values);
	for (const copy of marks) assert.deepEqual(copy.marks, [person]);
});
