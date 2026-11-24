import { test } from "node:test";
import assert from "node:assert/strict";
import { area, loopsToPath, marchingSquares, traceLayers } from "../components/vectorize/trace.js";

// RGBA bytes for a `size` square image, each pixel coloured by `paint(x, y)` → [r, g, b, a] or null.
function image(size, paint) {
	const rgba = new Uint8ClampedArray(size * size * 4);
	for (let y = 0; y < size; y++)
		for (let x = 0; x < size; x++) {
			const colour = paint(x + 0.5, y + 0.5);
			if (colour) rgba.set(colour, (y * size + x) * 4);
		}
	return rgba;
}

// A disc of radius r round (cx, cy), anti-aliased: each pixel's opacity is how much it covers.
const disc = (cx, cy, r, rgb) => (x, y) => {
	const coverage = Math.min(1, Math.max(0, r - Math.hypot(x - cx, y - cy) + 0.5));
	return coverage > 0 ? [...rgb, Math.round(coverage * 255)] : null;
};

test("an anti-aliased disc traces to one loop round it, between the pixels", () => {
	const layers = traceLayers(image(64, disc(32, 32, 20, [40, 200, 90])), 64, 64, { colours: 2, tolerance: 0.25 });
	assert.equal(layers.length, 1);
	assert.equal(layers[0].colour.length, 7);
	assert.equal(layers[0].loops.length, 1);
	const [loop] = layers[0].loops;
	assert.ok(Math.abs(Math.abs(area(loop)) - Math.PI * 400) < 12, `area ${Math.abs(area(loop))} ≈ ${Math.PI * 400}`);
	for (const [x, y] of loop) assert.ok(Math.abs(Math.hypot(x - 32, y - 32) - 20) < 0.35, "every point on the disc's edge");
});

test("a ring traces to an outer and an inner loop", () => {
	const ring = (x, y) => {
		const d = Math.hypot(x - 32, y - 32);
		return d < 24 && d > 12 ? [0, 0, 0, 255] : null;
	};
	const [layer] = traceLayers(image(64, ring), 64, 64);
	assert.equal(layer.loops.length, 2);
});

test("two colours stack: the commoner is the bottom layer and covers what the other one does", () => {
	const paint = (x, y) => (Math.hypot(x - 32, y - 32) < 8 ? [255, 0, 0, 255] : x > 4 && x < 60 && y > 4 && y < 60 ? [0, 0, 255, 255] : null);
	const layers = traceLayers(image(64, paint), 64, 64, { colours: 2 });
	assert.deepEqual(
		layers.map((layer) => layer.colour),
		["#0000ff", "#ff0000"],
	);
	assert.equal(layers[0].loops.length, 1, "no hole where the red sits");
	assert.ok(Math.abs(area(layers[0].loops[0])) > 55 * 55 - 1);
});

test("specks below minArea are dropped; an empty image gives no layers", () => {
	const speck = (x, y) => (x < 1 && y < 1 ? [0, 0, 0, 255] : x > 10 && x < 30 && y > 10 && y < 30 ? [0, 0, 0, 255] : null);
	assert.equal(traceLayers(image(40, speck), 40, 40, { minArea: 4 })[0].loops.length, 1);
	assert.deepEqual(traceLayers(new Uint8ClampedArray(16 * 4), 4, 4), []);
});

test("a saddle cell joins by its centre, and every loop closes", () => {
	const checker = new Float32Array([0.9, 0, 0, 0.9]);
	const loops = marchingSquares(checker, 2, 2);
	assert.equal(loops.length, 2, "diagonal pixels whose centre is under half stay apart");
	assert.equal(
		loopsToPath(
			[
				[
					[0, 0],
					[1, 0],
					[1, 1],
				],
			],
			2,
		),
		"M0 0L2 0L2 2Z",
	);
});
