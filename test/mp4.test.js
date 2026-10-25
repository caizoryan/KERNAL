import test from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../core/evaluate.js";
import * as mp4 from "../components/mp4/mp4.js";
import { frameTiming, placeFrame, videoLength } from "../components/mp4/timing.js";
import { id as numberId, schema, inputs, outputs, transform } from "../components/number/number.js";

test("without a time, frames follow each other 1/fps apart", () => {
	assert.deepEqual(frameTiming([null, null, null], 25), [
		{ timestamp: 0, duration: 40000 },
		{ timestamp: 40000, duration: 40000 },
		{ timestamp: 80000, duration: 40000 },
	]);
	assert.equal(videoLength([null, null, null], 25), 0.12);
});

test("with times, each frame sits at its time from the first and lasts to the next; the last lasts one frame", () => {
	assert.deepEqual(frameTiming([2, 2.5, 4], 10), [
		{ timestamp: 0, duration: 500000 },
		{ timestamp: 500000, duration: 1500000 },
		{ timestamp: 2000000, duration: 100000 },
	]);
	assert.equal(videoLength([2, 2.5, 4], 10), 2.1);
	assert.deepEqual(frameTiming([], 24), []);
	assert.equal(videoLength([], 24), 0);
});

test("a frame goes in time order, and replaces one recorded at the same time", () => {
	assert.deepEqual(placeFrame([], 1), { index: 0, replace: false });
	assert.deepEqual(placeFrame([0, 1, 2], 1.5), { index: 2, replace: false });
	assert.deepEqual(placeFrame([0, 1, 2], 1), { index: 1, replace: true });
	assert.deepEqual(placeFrame([0, 1, 2], 3), { index: 3, replace: false });
	assert.deepEqual(placeFrame([1, 2], 0), { index: 0, replace: false }, "a looped time goes back to the start");
});

test("the mp4 node takes a time input, wired only when an edge feeds it", () => {
	const number = { id: numberId, schema, inputs, outputs, transform };
	const doc = (edges) => ({ nodes: { n: { component: "number", data: { value: 1.5 } }, m: { component: "mp4", data: {} } }, edges, variables: {}, functions: {} });
	const wired = evaluate(doc({ e: { from: { node: "n", output: "value" }, to: { node: "m", input: "time" } } }), { mp4, number }).m;
	assert.equal(wired.inputs.time, 1.5);
	assert.ok(wired.wired.includes("time"));
	const unwired = evaluate(doc({}), { mp4, number }).m;
	assert.equal(unwired.inputs.time, undefined);
	assert.ok(!unwired.wired.includes("time"));
});

test("the video node finds the frame for a time: wrapped when looping, held at the ends when not", async () => {
	const { target, transform } = await import("../components/video/video.js");
	assert.equal(target(2.5, 2, true), 0.5);
	assert.equal(target(2.5, 2, false), 1.999);
	assert.equal(target(-1, 2, true), 0);
	assert.equal(target(1, 0, true), 0, "duration unknown until the video loads");
	assert.deepEqual(transform({ src: "/fs/a.mp4", time: 1, x: 0, y: 0, width: 10 }, { end: "loop" }, {}), { marks: [], duration: 0 }, "off the browser, no marks");
});
