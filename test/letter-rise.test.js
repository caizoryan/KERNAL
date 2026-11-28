import { test } from "node:test";
import assert from "node:assert/strict";
import * as rise from "../components/letter-rise/letter-rise.js";

const text = { type: "text", text: "AB\nCD", x: 0, y: 0, fontSize: 20, leading: 30, fill: "black", fontFamily: "sans-serif" };
const run = (data) => rise.transform({ marks: [[text]] }, { progress: 0, leave: 0, stagger: 0, easing: "linear", order: "forward", from: "below", to: "above", distance: 1, mask: "line", ...data });
const letters = (marks) => marks.flatMap((mark) => (mark.type === "group" ? mark.marks : [mark]));

test("at 1 the letters stand where the text draws them, unmasked", () => {
	const { marks, count } = run({ progress: 1 });
	assert.equal(count, 4);
	assert.ok(marks.every((mark) => mark.type === "text"));
	// Estimates: half an em a character, the em box's top 0.8 em above the baseline, lines 30 apart.
	assert.deepEqual(marks.map((mark) => [mark.text, mark.x, mark.y]), [["A", 5, 0], ["B", 15, 0], ["C", 5, 30], ["D", 15, 30]]);
});

test("before 1 each line is masked by its own band and the letters wait `distance` ems below", () => {
	const { marks } = run({ progress: 0 });
	assert.equal(marks.length, 2, "one clipped group per line");
	const [first, second] = marks;
	assert.deepEqual(first.clip, [{ type: "rect", x: -15, y: 0, width: 50, height: 16 + 0.28 * 20 }]);
	assert.equal(second.clip[0].y, 30);
	assert.deepEqual(letters(marks).map((mark) => mark.y), [20, 20, 50, 50], "a whole em down");
	assert.deepEqual(letters(run({ progress: 0, from: "above" }).marks).map((mark) => mark.y), [-20, -20, 10, 10]);
});

test("stagger sets the letters off one after another, in reading order or reversed", () => {
	const ys = (data) => letters(run({ progress: 0.5, stagger: 0.6, ...data }).marks).map((mark, i) => mark.y - [0, 0, 30, 30][i]);
	const forward = ys({});
	assert.ok(forward[0] < forward[1] && forward[1] < forward[2] && forward[2] <= forward[3], "the first is highest");
	const reverse = ys({ order: "reverse" });
	assert.ok(reverse[3] < reverse[0]);
});

test("mask none slides the letters without clipping", () => {
	assert.ok(run({ progress: 0.5, mask: "none" }).marks.every((mark) => mark.type === "text"));
});

test("leave takes the letters out past the other side of the mask, then nothing is drawn", () => {
	const half = run({ progress: 1, leave: 0.5 });
	assert.ok(half.marks.every((mark) => mark.type === "group"), "masked again while leaving");
	assert.deepEqual(letters(half.marks).map((mark) => mark.y), [-10, -10, 20, 20], "half an em up");
	assert.deepEqual(letters(run({ progress: 1, leave: 0.5, to: "below" }).marks).map((mark) => mark.y), [10, 10, 40, 40]);
	assert.deepEqual(run({ progress: 1, leave: 1 }), { marks: [], count: 4 });
	const staggeredOut = letters(run({ progress: 1, leave: 0.5, stagger: 0.6 }).marks).map((mark, i) => mark.y - [0, 0, 30, 30][i]);
	assert.ok(staggeredOut[0] < staggeredOut[3], "the first leaves first");
});
