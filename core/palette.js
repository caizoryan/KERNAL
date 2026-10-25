// A palette pulled from pixels (DOM-free): the `count` colours that best stand for an image, most
// of the image first. `pixels` is RGBA bytes, as a canvas's getImageData gives them; a pixel less
// than half opaque is left out. The pixels are first counted into a 32-level-per-channel
// histogram, then k-means groups the histogram's colours, starting from colours far apart (the
// commonest first, then each next the one farthest from those chosen), so the same pixels always
// give the same palette. Returns [{ colour: "#rrggbb", share }], `share` being the part of the
// counted pixels nearest that colour (0 to 1). Fewer colours come back when the image has fewer.
// With `vivid`, each pixel counts by how colourful it is (its chroma, squared), so greys, whites
// and blacks hardly count and the image's strongest colours come out ahead of its commonest; a
// share is then of that colourfulness, not of the pixels.

import { toHex } from "./colour.js";

const ROUNDS = 12;

export function extractPalette(pixels, count, { vivid = false } = {}) {
	const buckets = histogram(pixels)
		.map((bucket) => (vivid ? { ...bucket, weight: bucket.weight * chroma(bucket) ** 2 } : bucket))
		.filter((bucket) => bucket.weight > 0);
	const total = buckets.reduce((sum, bucket) => sum + bucket.weight, 0);
	const k = Math.min(Math.max(1, Math.floor(count) || 1), buckets.length);
	if (!total) return [];
	let centres = farthestPoints(buckets, k);
	let nearest = [];
	for (let round = 0; round < ROUNDS; round++) {
		nearest = buckets.map((bucket) => closest(bucket, centres));
		const sums = centres.map(() => ({ r: 0, g: 0, b: 0, weight: 0 }));
		buckets.forEach((bucket, i) => {
			const sum = sums[nearest[i]];
			sum.r += bucket.r * bucket.weight;
			sum.g += bucket.g * bucket.weight;
			sum.b += bucket.b * bucket.weight;
			sum.weight += bucket.weight;
		});
		// A centre left with no colours keeps where it was.
		const moved = sums.map((sum, i) => (sum.weight ? { r: sum.r / sum.weight, g: sum.g / sum.weight, b: sum.b / sum.weight } : centres[i]));
		const settled = moved.every((centre, i) => distance(centre, centres[i]) < 0.25);
		centres = moved;
		if (settled) break;
	}
	nearest = buckets.map((bucket) => closest(bucket, centres));
	const weights = centres.map(() => 0);
	buckets.forEach((bucket, i) => (weights[nearest[i]] += bucket.weight));
	return centres
		.map((centre, i) => ({ colour: toHex(centre), share: weights[i] / total }))
		.filter((entry) => entry.share > 0)
		.sort((a, b) => b.share - a.share);
}

// Each 5-bit-per-channel bin a pixel falls in, as the mean of its pixels and how many there were.
function histogram(pixels) {
	const bins = new Map();
	for (let i = 0; i + 3 < pixels.length; i += 4) {
		if (pixels[i + 3] < 128) continue;
		const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]];
		const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
		const bin = bins.get(key);
		if (bin) {
			bin.r += r;
			bin.g += g;
			bin.b += b;
			bin.weight++;
		} else bins.set(key, { r, g, b, weight: 1 });
	}
	return [...bins.values()].map(({ r, g, b, weight }) => ({ r: r / weight, g: g / weight, b: b / weight, weight }));
}

function farthestPoints(buckets, k) {
	const centres = [buckets.reduce((best, bucket) => (bucket.weight > best.weight ? bucket : best))];
	while (centres.length < k) {
		let next = null;
		let far = -1;
		for (const bucket of buckets) {
			const gap = Math.min(...centres.map((centre) => distance(bucket, centre)));
			if (gap > far) [next, far] = [bucket, gap];
		}
		if (far <= 0) break;
		centres.push(next);
	}
	return centres.map(({ r, g, b }) => ({ r, g, b }));
}

const chroma = ({ r, g, b }) => (Math.max(r, g, b) - Math.min(r, g, b)) / 255;

const distance = (a, b) => (a.r - b.r) ** 2 + (a.g - b.g) ** 2 + (a.b - b.b) ** 2;

function closest(colour, centres) {
	let best = 0;
	for (let i = 1; i < centres.length; i++) if (distance(colour, centres[i]) < distance(colour, centres[best])) best = i;
	return best;
}
