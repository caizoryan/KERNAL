import { test } from "node:test";
import assert from "node:assert/strict";
import * as stems from "../components/stems.js";

const base = { width: 200, count: 2, stemWidth: 40, shoulder: 30, bottom: 100, peak: 0, seed: 0, xJitter: 0, widthJitter: 0, shoulderJitter: 0 };

test("stems hang centred in their slots, with a peak on the rim between them", () => {
	const { d, stems: boxes } = stems.transform(base);
	assert.equal(d, "M0 0L30 30V100H70V30L100 0L130 30V100H170V30L200 0Z");
	assert.deepEqual(boxes, [
		{ x: 30, y: 30, width: 40, height: 70 },
		{ x: 130, y: 30, width: 40, height: 70 },
	]);
});

test("the peak never drops below the shoulders either side", () => {
	assert.match(stems.transform({ ...base, peak: 50 }).d, /L100 30L/);
});

test("one seed is one variation, and jittered stems stay inside their slots", () => {
	const props = { ...base, count: 4, xJitter: 100, widthJitter: 100, shoulderJitter: 20, seed: 7 };
	assert.equal(stems.transform(props).d, stems.transform(props).d);
	assert.notEqual(stems.transform(props).d, stems.transform({ ...props, seed: 8 }).d);
	stems.layout(props).forEach((box, i) => {
		assert.ok(box.x >= 50 * i - 1e-9 && box.x + box.width <= 50 * (i + 1) + 1e-9);
		assert.ok(box.y <= 100);
	});
});
