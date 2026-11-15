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

test("facing inward turns each copy half round about its anchor, so its top points at the centre", () => {
	const values = { ...defaults, marks: [[{ type: "rect", x: 0, y: 0, width: 10, height: 10 }]], count: 4, radius: 50, centreX: 100, centreY: 100, anchorX: 5, anchorY: 10 };
	const { marks } = kaleidoscope.transform(values, { ...values, facing: "inward" });
	assert.deepEqual(marks.map((m) => m.rotation), [180, 270, 360, 450]);
	// The anchors stay on the ring where facing outward puts them.
	const anchors = marks.map((m) => place(m, { x: 5, y: 10 }));
	[[100, 50], [150, 100], [100, 150], [50, 100]].forEach(([x, y], i) => {
		close(anchors[i].x, x);
		close(anchors[i].y, y);
	});
	// The top of the first copy is nearer the centre than its anchor.
	close(place(marks[0], { x: 5, y: 0 }).y, 60);
});

test("anchor centre or bottom anchors each source by its own box", () => {
	const square = { type: "rect", x: 0, y: 0, width: 10, height: 10 };
	const far = { type: "rect", x: 100, y: 50, width: 20, height: 40 };
	assert.deepEqual(kaleidoscope.anchorOf([square], "point", { anchorX: 3, anchorY: 4 }), { x: 3, y: 4 });
	assert.deepEqual(kaleidoscope.anchorOf([far], "centre"), { x: 110, y: 70 });
	assert.deepEqual(kaleidoscope.anchorOf([far], "bottom"), { x: 110, y: 90 });
	assert.deepEqual(kaleidoscope.anchorOf([], "centre", { anchorX: 1, anchorY: 2 }), { x: 1, y: 2 });
	// Two sources, each standing on the ring by its own bottom middle.
	const values = { ...defaults, marks: [[square], [far]], count: 2, radius: 50, centreX: 0, centreY: 0 };
	const { marks } = kaleidoscope.transform(values, { ...values, anchor: "bottom" });
	const a = place(marks[0], { x: 5, y: 10 });
	const b = place(marks[1], { x: 110, y: 90 });
	close(a.x, 0); close(a.y, -50);
	close(b.x, 0); close(b.y, 50);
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

test("its Handle sets the radius to the pointer's distance from the centre, unless radius is wired", () => {
	assert.deepEqual(kaleidoscope.radiusTo({ centreX: 100, centreY: 100 }, { x: 130, y: 140 }), { radius: 50 });
	assert.deepEqual(kaleidoscope.radiusTo({ centreX: 100, centreY: 100 }, { x: 130, y: 140 }, ["radius"]), {});
});

test("its Handle steps the count by whole copies, never below one", () => {
	assert.deepEqual(kaleidoscope.steppedCount({ count: 8 }, 1), { count: 9 });
	assert.deepEqual(kaleidoscope.steppedCount({ count: 8 }, -3), { count: 5 });
	assert.deepEqual(kaleidoscope.steppedCount({ count: 2 }, -5), { count: 1 });
	assert.deepEqual(kaleidoscope.steppedCount({ count: 1 }, -1), {}, "nothing to change");
	assert.deepEqual(kaleidoscope.steppedCount({ count: 8 }, 0), {});
	assert.deepEqual(kaleidoscope.steppedCount({ count: 8 }, 1, ["count"]), {});
});

test("its Handle moves the centre, as the move verb a group move calls", () => {
	const values = { ...defaults, marks: [[{ type: "rect", x: 0, y: 0, width: 10, height: 10 }]] };
	const { handle } = kaleidoscope.transform(values, values);
	assert.deepEqual(handle.move({ centreX: 300, centreY: 300 }, 5, -10, []), { centreX: 305, centreY: 290 });
	assert.deepEqual(handle.move({ centreX: 300, centreY: 300 }, 5, -10, ["centreY"]), { centreX: 305 });
	// It is hit over the copies, not the empty middle of the ring.
	assert.equal(handle.hit({ x: 305, y: 225 }), true);
	assert.equal(handle.hit({ x: 0, y: 0 }), false);
});

test("several sources take the copies in turn, in connection order", () => {
	const [a, b, c] = ["a", "b", "c"].map((d) => ({ type: "path", d }));
	const values = { ...defaults, marks: [[a], [b, c]], count: 5 };
	const { marks } = kaleidoscope.transform(values, values);
	assert.deepEqual(marks.map((m) => m.marks), [[a], [b, c], [a], [b, c], [a]]);
	// A source with nothing in it is skipped, so it leaves no empty copy.
	const skipping = kaleidoscope.transform({ ...values, marks: [[a], [], [b]] }, values);
	assert.deepEqual(skipping.marks.map((m) => m.marks), [[a], [b], [a], [b], [a]]);
	// Nothing wired leaves the ring of empty copies.
	assert.deepEqual(kaleidoscope.transform({ ...values, marks: [] }, values).marks.map((m) => m.marks), [[], [], [], [], []]);
});
