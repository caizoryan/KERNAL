// Tracing pixels into filled outlines (DOM-free). `traceLayers(rgba, width, height, options)` takes
// RGBA bytes, as a canvas's getImageData gives them, and returns [{ colour, loops }], one layer per
// colour, to be drawn in that order: each loop a closed list of [x, y] points in pixel units (0 at
// the image's top-left corner, a pixel 1 across), filled even-odd.
//
// The pixels are first grouped into at most `colours` colours (core/palette.js); a pixel less than
// `alphaCutoff` opaque (0 to 1) belongs to none. A layer covers its own colour and every colour
// drawn after it, so the layers stack with no hairline seams between them. Each layer is traced by
// marching squares at half coverage, the coverage of a pixel being its opacity, so an anti-aliased
// edge is placed between pixels where it really fell rather than on the pixel grid. Loops are
// then simplified to within `tolerance` pixels (Ramer–Douglas–Peucker) and loops enclosing less
// than `minArea` square pixels (specks) dropped.

import { extractPalette } from "../../core/palette.js";

export function traceLayers(rgba, width, height, { colours = 4, tolerance = 0.5, minArea = 4, alphaCutoff = 0.03 } = {}) {
	const palette = extractPalette(rgba, colours).map(({ colour }) => colour);
	if (!palette.length) return [];
	const rgb = palette.map(hexToRgb);
	// Each pixel's colour: its nearest in the palette, -1 when (nearly) clear.
	const label = new Int8Array(width * height);
	const cutoff = alphaCutoff * 255;
	for (let i = 0; i < width * height; i++) {
		const o = i * 4;
		if (rgba[o + 3] < cutoff) {
			label[i] = -1;
			continue;
		}
		let best = 0;
		let bestDistance = Infinity;
		for (let c = 0; c < rgb.length; c++) {
			const dr = rgba[o] - rgb[c][0];
			const dg = rgba[o + 1] - rgb[c][1];
			const db = rgba[o + 2] - rgb[c][2];
			const distance = dr * dr + dg * dg + db * db;
			if (distance < bestDistance) [best, bestDistance] = [c, distance];
		}
		label[i] = best;
	}
	// The palette comes commonest first; that order is the drawing order, so the commonest colour
	// is the bottom layer and the rarer ones sit on it.
	return palette
		.map((colour, layer) => {
			const coverage = new Float32Array(width * height);
			for (let i = 0; i < coverage.length; i++) if (label[i] >= layer) coverage[i] = rgba[i * 4 + 3] / 255;
			const loops = marchingSquares(coverage, width, height)
				.filter((loop) => Math.abs(area(loop)) >= minArea)
				.map((loop) => simplifyLoop(loop, tolerance))
				.filter((loop) => loop.length >= 3);
			return { colour, loops };
		})
		.filter((layer) => layer.loops.length);
}

// The outlines of where `values` (one per pixel, 0 to 1) is at least a half, as closed loops. The
// grid is read with a ring of 0s round it, so every loop closes. Corners sit at pixel centres.
export function marchingSquares(values, width, height) {
	const gw = width + 2;
	const gh = height + 2;
	const at = (x, y) => (x < 1 || y < 1 || x > width || y > height ? 0 : values[(y - 1) * width + (x - 1)]);
	const inside = new Uint8Array(gw * gh);
	for (let y = 1; y <= height; y++) for (let x = 1; x <= width; x++) inside[y * gw + x] = at(x, y) >= 0.5 ? 1 : 0;

	// Each crossing sits on a grid edge: horizontal edge (x, y)–(x+1, y) is 2·(y·gw + x), vertical
	// edge (x, y)–(x, y+1) is 2·(y·gw + x) + 1. Every crossed edge borders two cells, so each crossing
	// joins exactly two segments.
	const points = new Map();
	const links = new Map();
	const crossing = (id, x0, y0, x1, y1) => {
		if (!points.has(id)) {
			const a = at(x0, y0);
			const b = at(x1, y1);
			const t = Math.min(1, Math.max(0, (0.5 - a) / (b - a)));
			// Grid point (x, y) is the centre of pixel (x - 1, y - 1): at x - 0.5 in pixel units.
			points.set(id, [x0 + (x1 - x0) * t - 0.5, y0 + (y1 - y0) * t - 0.5]);
		}
		return id;
	};
	const link = (a, b) => {
		links.has(a) ? links.get(a).push(b) : links.set(a, [b]);
		links.has(b) ? links.get(b).push(a) : links.set(b, [a]);
	};
	for (let y = 0; y < gh - 1; y++) {
		for (let x = 0; x < gw - 1; x++) {
			const tl = inside[y * gw + x];
			const tr = inside[y * gw + x + 1];
			const br = inside[(y + 1) * gw + x + 1];
			const bl = inside[(y + 1) * gw + x];
			if (tl === tr && tr === br && br === bl) continue;
			// The crossed edges, clockwise from the top.
			const crossed = [];
			if (tl !== tr) crossed.push(crossing(2 * (y * gw + x), x, y, x + 1, y));
			if (tr !== br) crossed.push(crossing(2 * (y * gw + x + 1) + 1, x + 1, y, x + 1, y + 1));
			if (br !== bl) crossed.push(crossing(2 * ((y + 1) * gw + x), x, y + 1, x + 1, y + 1));
			if (bl !== tl) crossed.push(crossing(2 * (y * gw + x) + 1, x, y, x, y + 1));
			if (crossed.length === 2) link(crossed[0], crossed[1]);
			else {
				// A saddle (opposite corners alike): the cell's centre decides which pair joins. Where the
				// centre is as the top-left corner, top-left and bottom-right connect through it, so the
				// lines cut off the other two corners.
				const centre = (at(x, y) + at(x + 1, y) + at(x + 1, y + 1) + at(x, y + 1)) / 4 >= 0.5 ? 1 : 0;
				const [top, right, bottom, left] = crossed;
				if (centre === tl) (link(top, right), link(bottom, left));
				else (link(left, top), link(right, bottom));
			}
		}
	}

	const loops = [];
	const seen = new Set();
	for (const start of links.keys()) {
		if (seen.has(start)) continue;
		const loop = [];
		let previous = null;
		let current = start;
		while (!seen.has(current)) {
			seen.add(current);
			loop.push(points.get(current));
			const [a, b] = links.get(current);
			const next = a === previous ? b : a;
			[previous, current] = [current, next];
		}
		loops.push(loop);
	}
	return loops;
}

// The loop's signed area (shoelace).
export function area(loop) {
	let sum = 0;
	for (let i = 0; i < loop.length; i++) {
		const [x0, y0] = loop[i];
		const [x1, y1] = loop[(i + 1) % loop.length];
		sum += x0 * y1 - x1 * y0;
	}
	return sum / 2;
}

// A closed loop simplified to within `tolerance`: cut at its first point and the point farthest
// from it, each half simplified on its own.
export function simplifyLoop(loop, tolerance) {
	if (loop.length < 4 || !(tolerance > 0)) return loop;
	let far = 0;
	let farthest = -1;
	for (let i = 1; i < loop.length; i++) {
		const d = (loop[i][0] - loop[0][0]) ** 2 + (loop[i][1] - loop[0][1]) ** 2;
		if (d > farthest) [far, farthest] = [i, d];
	}
	const first = simplify(loop.slice(0, far + 1), tolerance);
	const second = simplify([...loop.slice(far), loop[0]], tolerance);
	return [...first.slice(0, -1), ...second.slice(0, -1)];
}

// Ramer–Douglas–Peucker on an open line, without recursion (long outlines would overflow).
function simplify(line, tolerance) {
	const keep = new Uint8Array(line.length);
	keep[0] = keep[line.length - 1] = 1;
	const stack = [[0, line.length - 1]];
	while (stack.length) {
		const [from, to] = stack.pop();
		let worst = -1;
		let index = -1;
		for (let i = from + 1; i < to; i++) {
			const d = offLine(line[i], line[from], line[to]);
			if (d > worst) [worst, index] = [d, i];
		}
		if (worst > tolerance) {
			keep[index] = 1;
			stack.push([from, index], [index, to]);
		}
	}
	return line.filter((_, i) => keep[i]);
}

// How far `p` is from the line through `a` and `b` (from `a`, when they meet).
function offLine([px, py], [ax, ay], [bx, by]) {
	const dx = bx - ax;
	const dy = by - ay;
	const length = Math.hypot(dx, dy);
	if (!length) return Math.hypot(px - ax, py - ay);
	return Math.abs(dy * px - dx * py + bx * ay - by * ax) / length;
}

// A layer's loops as one path `d`, each point scaled by `scale`, to 2 decimals.
export function loopsToPath(loops, scale = 1) {
	const n = (v) => +(v * scale).toFixed(2);
	return loops.map((loop) => `M${loop.map(([x, y]) => `${n(x)} ${n(y)}`).join("L")}Z`).join("");
}

const hexToRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
