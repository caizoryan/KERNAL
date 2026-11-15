import { markLines } from "../core/mark-rings.js";

// A squiggle: a wave run along a path. The path is every line, path, polygon, rect or circle
// wired into `path` (each subpath on its own; curves cut into pieces, closed shapes kept closed),
// or, with nothing wired there, the SVG path `d` in `d` (draw-line's `d`, wg-person's `d`).
//
// The wave swings `amplitude` points to either side of the path, one full wave about every
// `wavelength` points along it. The wavelength is stretched a little so the waves fit: a whole
// number of them round a closed path, which so joins up, and a whole number of half-waves along
// an open one, which so starts and ends on the path itself. `phase` slides the wave along the
// path, in waves (wire a time into it to make it crawl; the ends of an open path then leave it).
// `shape` "wave" is a smooth curve through the crests and crossings; "zigzag" joins the crests by
// straight lines.
//
// `wobble` (0 to 1) makes it uneven, as if drawn by hand: each crest is taller or shorter and
// sits earlier or later, by its own stable random amount; `seed` picks other amounts. The path's
// direction is read across a quarter of a wave, which eases the wave round sharp corners (a crest
// landing right on one can still come out pointed).
//
// `marks` is one path mark with a subpath per line, in `stroke`/`strokeWeight`/`fill` with round
// caps and joins; `d` is its path `d`, to wire on.

export const id = "squiggle";
export const icon = "./icons/squiggle.svg";

export const schema = {
	d: { kind: "string", default: "M40 120 C140 20 220 220 360 120" },
	amplitude: { kind: "number", default: 8, min: 0, step: 0.5 },
	wavelength: { kind: "number", default: 24, min: 1 },
	phase: { kind: "number", default: 0, step: 0.05 },
	shape: { kind: "choice", options: ["wave", "zigzag"], default: "wave" },
	wobble: { kind: "number", default: 0, min: 0, max: 1, step: 0.05 },
	seed: { kind: "number", default: 0, step: 1 },
	stroke: { kind: "colour", default: "black", group: "style" },
	strokeWeight: { kind: "number", default: 2, min: 0, group: "style" },
	fill: { kind: "colour", default: null, group: "style" },
};

export const inputs = {
	path: { kind: "marks", collect: true },
	d: { kind: "string" },
	amplitude: { kind: "number" },
	wavelength: { kind: "number" },
	phase: { kind: "number" },
	wobble: { kind: "number" },
	seed: { kind: "number" },
	stroke: { kind: "colour" },
	strokeWeight: { kind: "number" },
	fill: { kind: "colour" },
};

export const outputs = { marks: { kind: "marks" }, d: { kind: "string" } };

export function transform(inputs, data = {}) {
	const p = { ...data, ...inputs };
	const wavelength = Math.max(1, Number(p.wavelength) || 0);
	const step = Math.min(1, wavelength / 16);
	const wired = markLines([p.path ?? []].flat(Infinity), step);
	const lines = wired.length ? wired : markLines([{ type: "path", d: String(p.d ?? "") }], step);
	const d = lines
		.map((line) => squiggle(line, { ...p, wavelength }))
		.filter(Boolean)
		.join(" ");
	return {
		d,
		marks: d ? [{ type: "path", d, x: 0, y: 0, fill: p.fill, stroke: p.stroke, strokeWeight: p.strokeWeight, lineCap: "round", lineJoin: "round" }] : [],
	};
}

// One line as a squiggle's subpath; "" for a line with no length.
//
// Positions along the line are counted in half-waves, `h` from 0 to `halves`; `g = h - 2·phase`
// is the same place on the wave, which crosses the path at each whole `g` and has a crest between
// each two crossings, to one side then the other. The subpath runs through those crossings and
// crests (and, on an open line, its two ends, wherever on the wave they fall).
export function squiggle({ points, closed }, { amplitude = 0, wavelength = 24, phase = 0, shape = "wave", wobble = 0, seed = 0 } = {}) {
	const line = dedupe(points, closed);
	if (line.length < 2) return "";
	if (closed) line.push(line[0]);
	const lengths = [0];
	for (let i = 1; i < line.length; i++) lengths.push(lengths[i - 1] + Math.hypot(line[i].x - line[i - 1].x, line[i].y - line[i - 1].y));
	const total = lengths.at(-1);
	if (!(total > 1e-6)) return "";

	const halves = closed ? 2 * Math.max(1, Math.round(total / wavelength)) : Math.max(1, Math.round((2 * total) / wavelength));
	const half = total / halves; // a half-wave's length along the line
	const height = Math.max(0, Number(amplitude) || 0);
	const uneven = Math.max(0, Math.min(1, Number(wobble) || 0));
	const shift = 2 * (Number(phase) || 0);
	// Round a closed line the crests repeat, so the last meets the first.
	const crestOf = (j) => {
		const k = closed ? ((j % halves) + halves) % halves : j;
		return {
			at: j + 0.5 + uneven * 0.6 * (random(seed, k, 1) - 0.5),
			height: (j % 2 ? -1 : 1) * height * (1 + uneven * 1.2 * (random(seed, k, 2) - 0.5)),
		};
	};
	// The wave's height at `g`: a quarter sine up to its half-wave's crest and another down from it.
	const waveAt = (g) => {
		const j = Math.floor(g);
		const crest = crestOf(j);
		const t = g < crest.at ? (g - j) / (crest.at - j) : (j + 1 - g) / (j + 1 - crest.at);
		return crest.height * Math.sin((Math.PI / 2) * t);
	};

	// The point `distance` along the line, wrapping round a closed one and stopping at an open one's ends.
	const along = (distance) => {
		const s = closed ? ((distance % total) + total) % total : Math.max(0, Math.min(total, distance));
		let i = 1;
		while (i < lengths.length - 1 && lengths[i] < s) i++;
		const t = lengths[i] > lengths[i - 1] ? (s - lengths[i - 1]) / (lengths[i] - lengths[i - 1]) : 0;
		return { x: line[i - 1].x + (line[i].x - line[i - 1].x) * t, y: line[i - 1].y + (line[i].y - line[i - 1].y) * t };
	};
	// The point of the squiggle at `h`: the line's point there, moved `offset` to its left. The
	// line's direction is read across a quarter of a wave, which eases its corners.
	const place = (h, offset) => {
		const s = h * half;
		const at = along(s);
		const [a, b] = [along(s - half / 4), along(s + half / 4)];
		const length = Math.hypot(b.x - a.x, b.y - a.y);
		if (!(length > 1e-9)) return at;
		return { x: at.x + ((b.y - a.y) / length) * offset, y: at.y - ((b.x - a.x) / length) * offset };
	};

	const first = Math.floor(-shift);
	const keys = []; // [h, offset], in order along the line
	for (let j = first; j <= first + halves; j++) {
		const crest = crestOf(j);
		if (shape !== "zigzag") keys.push([j + shift, 0]);
		keys.push([crest.at + shift, crest.height]);
	}
	const inside = closed ? keys.filter(([h]) => h >= 0 && h < halves) : keys.filter(([h]) => h > 1e-6 && h < halves - 1e-6);
	const ends = closed ? [] : [[0, waveAt(-shift)], [halves, waveAt(halves - shift)]];
	const path = [ends[0], ...inside, ends[1]].filter(Boolean).map(([h, offset]) => place(h, offset));
	return shape === "zigzag" ? straight(path, closed) : curved(path, closed);
}

// The points with repeats dropped (and, on a closed line, a last point back on the first).
function dedupe(points, closed) {
	const out = [];
	for (const { x, y } of points ?? []) {
		const last = out.at(-1);
		if (!last || Math.hypot(x - last.x, y - last.y) > 1e-6) out.push({ x, y });
	}
	if (closed && out.length > 1 && Math.hypot(out[0].x - out.at(-1).x, out[0].y - out.at(-1).y) <= 1e-6) out.pop();
	return out;
}

// A stable number from 0 to 1 for a seed, a crest and a use.
function random(seed, index, salt) {
	let n = (Math.imul(Math.round(Number(seed) || 0), 0x9e3779b1) ^ Math.imul(index, 0x85ebca6b) ^ Math.imul(salt, 0xc2b2ae35)) >>> 0;
	n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d);
	n = Math.imul(n ^ (n >>> 12), 0x297a2d39);
	return ((n ^ (n >>> 15)) >>> 0) / 4294967296;
}

const number = (value) => String(Math.round(value * 100) / 100);
const pair = ({ x, y }) => `${number(x)} ${number(y)}`;

const straight = (points, closed) => `M${points.map(pair).join(" L")}${closed ? " Z" : ""}`;

// A Catmull–Rom curve through the points as cubic Béziers, as draw-line's: each piece's handles a
// sixth of the way along the line between its neighbours. An open curve's ends repeat themselves;
// a closed one's neighbours wrap round.
function curved(points, closed) {
	const count = points.length;
	const at = (i) => (closed ? points[((i % count) + count) % count] : points[Math.max(0, Math.min(count - 1, i))]);
	let d = `M${pair(points[0])}`;
	for (let i = 0; i < (closed ? count : count - 1); i++) {
		const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
		const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 };
		const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
		d += ` C${pair(c1)} ${pair(c2)} ${pair(p2)}`;
	}
	return d + (closed ? " Z" : "");
}
