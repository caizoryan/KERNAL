import { test } from "node:test";
import assert from "node:assert/strict";
import { extractPalette } from "../core/palette.js";

// RGBA bytes: `n` pixels of each [r, g, b, a] given.
const pixels = (...runs) => new Uint8ClampedArray(runs.flatMap(([n, rgba]) => Array.from({ length: n }, () => rgba).flat()));

test("a palette gives the image's colours, the commonest first, with their shares", () => {
	const palette = extractPalette(pixels([30, [255, 0, 0, 255]], [10, [0, 0, 255, 255]]), 2);
	assert.deepEqual(palette, [
		{ colour: "#ff0000", share: 0.75 },
		{ colour: "#0000ff", share: 0.25 },
	]);
});

test("near colours are grouped and averaged, so few colours stand for many", () => {
	const palette = extractPalette(pixels([10, [250, 10, 10, 255]], [10, [240, 0, 0, 255]], [20, [0, 200, 0, 255]]), 2);
	assert.deepEqual(palette.map((entry) => entry.colour), ["#00c800", "#f50505"]);
	assert.deepEqual(palette.map((entry) => entry.share), [0.5, 0.5]);
});

test("see-through pixels are left out, and an image with fewer colours gives fewer", () => {
	const palette = extractPalette(pixels([5, [0, 0, 0, 255]], [50, [255, 255, 255, 0]]), 4);
	assert.deepEqual(palette, [{ colour: "#000000", share: 1 }]);
	assert.deepEqual(extractPalette(pixels([4, [9, 9, 9, 0]]), 3), [], "nothing opaque, no palette");
});

test("the same pixels always give the same palette", () => {
	const image = pixels(...Array.from({ length: 40 }, (_, i) => [1 + (i % 3), [(i * 37) % 256, (i * 91) % 256, (i * 53) % 256, 255]]));
	assert.deepEqual(extractPalette(image, 5), extractPalette(image, 5));
	assert.equal(extractPalette(image, 5).length, 5);
	assert.ok(Math.abs(extractPalette(image, 5).reduce((sum, entry) => sum + entry.share, 0) - 1) < 1e-9);
});

test("vivid counts each pixel by how colourful it is, so a little strong colour beats a lot of grey", () => {
	const image = pixels([90, [200, 200, 200, 255]], [10, [40, 160, 40, 255]]);
	assert.equal(extractPalette(image, 2)[0].colour, "#c8c8c8", "commonly, the grey comes first");
	assert.deepEqual(extractPalette(image, 2, { vivid: true }), [{ colour: "#28a028", share: 1 }], "the grey counts for nothing");
});
