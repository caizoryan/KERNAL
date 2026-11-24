import { test } from "node:test";
import assert from "node:assert/strict";
import { arrowStep } from "../components/slider/slider.js";

test("a slider's arrow step moves its value by whole steps, held to its range", () => {
	const data = { min: -90, max: 90, step: 0.1, value: 3 };
	assert.deepEqual(arrowStep(data, 1), { value: 3.1 });
	assert.deepEqual(arrowStep(data, -10), { value: 2 });
	assert.deepEqual(arrowStep(data, 7), { value: 3.7 }, "no float drift");
	assert.deepEqual(arrowStep(data, 1000), { value: 90 });
	assert.deepEqual(arrowStep(data, -1000), { value: -90 });
});

test("a slider with no usable step moves a hundredth of its range; a wired value doesn't move", () => {
	assert.deepEqual(arrowStep({ min: 0, max: 1, step: "any", value: 0.5 }, 1), { value: 0.51 });
	assert.deepEqual(arrowStep({ min: 80, max: 2000, step: 0, value: 190 }, -1), { value: 170.8 });
	assert.equal(arrowStep({ min: 0, max: 1, step: 0.1, value: 0.5 }, 1, ["value"]), null);
});
