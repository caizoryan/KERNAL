import test from "node:test";
import assert from "node:assert/strict";
import { advance, snap } from "../core/clock-step.js";

const play = (steps, step, fps = 24) => steps.reduce((state, elapsed) => advance(state, elapsed, step, fps), { time: 0, owed: 0 });

test("in seconds, playing advances time as it runs", () => {
	assert.equal(play([0.1, 0.15], "seconds").time, 0.25);
});

test("in frames, playing advances one whole frame at a time, as seconds", () => {
	assert.equal(play([1 / 24], "frames").time, 1 / 24);
	assert.equal(play([1 / 24, 1 / 24], "frames").time, 2 / 24);
	assert.equal(play([1 / 60, 1 / 60, 1 / 60], "frames").time, 1 / 24, "three 60 Hz ticks make one 24 fps frame");
	assert.equal(play([1 / 60], "frames").time, 0, "a tick shorter than a frame holds the frame");
});

test("in frames, a slow draw does not skip a frame", () => {
	const late = advance({ time: 0, owed: 0 }, 0.5, "frames", 24);
	assert.equal(late.time, 1 / 24);
	assert.equal(advance(late, 1 / 24, "frames", 24).time, 2 / 24);
});

test("snap holds a time on the nearest frame, never below zero", () => {
	assert.equal(snap(0.5, 24), 12 / 24);
	assert.equal(snap(0.53, 24), 13 / 24);
	assert.equal(snap(-1, 24), 0);
});
