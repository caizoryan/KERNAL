import assert from "node:assert/strict";
import { test } from "node:test";
import { chunksOf, nearest, scrubber, snapPoints, stepSnap } from "../app/history-chunks.js";

const minute = 60 * 1000;

test("a pause splits the Log into chunks of positions", () => {
	const timeline = [0, 1, 2, 30, 31, 90].map((m, i) => ({ author: i === 4 ? "bo" : "ana", time: m * minute }));
	const chunks = chunksOf(timeline, 10 * minute);
	assert.deepEqual(chunks.map(({ first, last, authors }) => [first, last, authors]), [[1, 3, ["ana"]], [4, 5, ["ana", "bo"]], [6, 6, ["ana"]]]);
	const points = snapPoints(chunks);
	assert.deepEqual(points, [0, 1, 3, 4, 5, 6]);
	assert.equal(nearest(points, 2.4), 3);
	assert.equal(stepSnap(points, 3, 1), 4);
	assert.equal(stepSnap(points, 3, -1), 1);
	assert.equal(stepSnap(points, 6, 1), 6);
});

test("fast drags snap to chunk boundaries; slow drags step one position at a time", () => {
	const points = [0, 100, 400, 600, 1000];
	const scrub = scrubber({ width: 200, live: 1000, points, fine: 6, fast: 0.4 });
	assert.equal(scrub.press(81, 0), 400, "a press near a boundary lands on it");
	assert.equal(scrub.press(50, 0), 250, "a press away from boundaries lands where it is");
	assert.equal(scrub.move(150, 50), 600, "a quick move snaps to the nearest boundary");
	let position;
	for (let t = 1000, x = 150; t < 1020 * 6; t += 100) position = scrub.move(++x, t);
	assert.ok(position > 600 && position < 620, `slow travel moved ${position - 600} positions`);
});

test("short Logs follow the pointer exactly", () => {
	const scrub = scrubber({ width: 300, live: 10, points: [0, 10] });
	assert.equal(scrub.press(90, 0), 3);
	assert.equal(scrub.move(210, 1), 7);
});
