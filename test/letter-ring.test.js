import { test } from "node:test";
import assert from "node:assert/strict";
import * as ring from "../components/letter-ring/letter-ring.js";

const text = { type: "text", text: "AB C", x: 100, y: 50, fontSize: 20, align: "left", fill: "black", fontFamily: "sans-serif" };
const run = (data, inputs = {}) => ring.transform({ marks: [[text]], ...inputs }, { progress: 0, stagger: 0, easing: "linear", order: "forward", centreX: 0, centreY: 0, radius: 100, angle: 0, sweep: 360, size: 1, ...data });
// Where each letter's middle is, from its mark (estimate: 0.8 em ascent, middle 0.35 em above the baseline).
const middle = (mark) => ({ x: mark.x, y: mark.y + 0.8 * mark.fontSize - 0.35 * mark.fontSize });

test("at progress 0 the letters stand where the text draws them, spaces skipped", () => {
	const { marks, count } = run({});
	assert.equal(count, 3);
	assert.deepEqual(marks.map((mark) => mark.text), ["A", "B", "C"]);
	// Half an em per character: A's middle is 5 in, B's 15, C's (after the space) 35.
	assert.deepEqual(marks.map((mark) => mark.x), [105, 115, 135]);
	assert.ok(marks.every((mark) => mark.y === 50 && mark.align === "center" && mark.fontSize === 20 && mark.fill === "black"));
});

test("at progress 1 they stand upright round the circle, spread over the sweep", () => {
	const { marks } = run({ progress: 1 });
	const at = marks.map(middle);
	assert.ok(Math.abs(at[0].x) < 1e-9 && Math.abs(at[0].y + 100) < 1e-9, "the first straight up");
	assert.ok(Math.abs(at[1].x - 100 * Math.sin((2 * Math.PI) / 3)) < 1e-9, "a third of the way round");
	const half = run({ progress: 1, sweep: 180 }).marks.map(middle);
	assert.ok(Math.abs(half[2].x) < 1e-9 && Math.abs(half[2].y - 100) < 1e-9, "a half sweep ends straight down");
});

test("stagger sets the letters off one after another, in order or reversed", () => {
	const start = run({}).marks.map(middle), end = run({ progress: 1 }).marks.map(middle);
	const moved = (data) => run(data).marks.map(middle).map((p, i) => Math.hypot(p.x - start[i].x, p.y - start[i].y) / Math.hypot(end[i].x - start[i].x, end[i].y - start[i].y));
	const forward = moved({ progress: 0.3, stagger: 0.5 });
	assert.ok(forward[0] > forward[1] && forward[1] > forward[2], "the first is furthest along");
	assert.equal(forward[2], 0, "the last has not set off");
	const reverse = moved({ progress: 0.3, stagger: 0.5, order: "reverse" });
	assert.ok(reverse[2] > reverse[0]);
	assert.deepEqual(moved({ progress: 0.4 }).map((v) => Math.round(v * 1e9) / 1e9), [0.4, 0.4, 0.4], "no stagger moves them together");
});

test("size scales the letters on the circle", () => {
	assert.ok(run({ progress: 1, size: 0.5 }).marks.every((mark) => mark.fontSize === 10));
	assert.ok(run({ progress: 0, size: 0.5 }).marks.every((mark) => mark.fontSize === 20));
});
