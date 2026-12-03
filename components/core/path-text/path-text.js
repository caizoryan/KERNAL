// Core path-text renders typography or supplies text to the graph.
import { markLines } from "@lp/sdk/mark-rings.js";
import { unionRings } from "@lp/sdk/polygon-ops.js";
import { letterMark, measurer, splitLetters } from "@lp/sdk/text-letters.js";

// Strings text along a path, a bead behind every letter. The text marks wired into `marks` are split
// into their letters (spaces skipped, every line one after another) and set out along the first line
// of the `path` marks (a path, polygon, circle, line…, as trim reads them), `spacing` points from one
// letter's middle to the next, the first `offset` points along. `orient` "upright" keeps every letter
// standing straight; "tangent" turns each with the path. Past an open path's ends the letters carry
// on straight, the way it was heading; round a closed one they wrap.
//
// Behind each letter is a bead `bead` ems across (centred on the letter's middle) in `beadFill`: a
// circle, or with `beadShape` "square" a square or "diamond" a diamond, its corners a bead apart
// (either turned with the letter when `orient` is "tangent");
// where beads overlap they are merged into one outline, so a string of them reads as one bumpy
// strand. `marks` is the strand and the letters over it (in the text's own fill); `beads` and
// `letters` are each alone. Animating `offset` slides the text along the path; typing the text (a
// typewriter wired into the text node) grows the strand from the path's start.
//
// Wire the same typewriter's `typed` into `typed` (with the typewriter's `appear` set to "typing")
// and each letter comes in over the first `fade` (0–1) of its own turn instead of all at once: the
// letter fades in, and its bead fades in at full size beside the strand (`beadIn` "fade", joining
// the strand once whole) or grows from nothing inside it ("grow"). `beadIn` "static", `fade` 0, or
// nothing wired into `typed` shows every letter and bead whole the moment it is typed. Letters are matched to the typed characters by position,
// spaces and line breaks counted, so the text should be the typewriter's.

export const icon = "./path-text.svg";

export const schema = {
	spacing: { kind: "number", default: 40, min: 0 },
	offset: { kind: "number", default: 0 },
	orient: { kind: "choice", options: ["upright", "tangent"], default: "upright" },
	bead: { kind: "number", default: 1.4, min: 0, step: 0.05, group: "style" },
	beadFill: { kind: "colour", default: "#c4c4c4", group: "style" },
	beadShape: { kind: "choice", options: ["circle", "square", "diamond"], default: "circle", group: "style" },
	fade: { kind: "number", default: 1, min: 0, max: 1, step: 0.05 },
	beadIn: { kind: "choice", options: ["fade", "grow", "static"], default: "fade" },
	precision: { kind: "number", default: 1, min: 0.05 },
};

export const inputs = {
	marks: { kind: "marks", collect: true },
	path: { kind: "marks", collect: true },
	spacing: { kind: "number" },
	offset: { kind: "number" },
	bead: { kind: "number" },
	beadFill: { kind: "colour" },
	typed: { kind: "number" },
	fade: { kind: "number" },
};

export const outputs = {
	marks: { kind: "marks" },
	beads: { kind: "marks" },
	letters: { kind: "marks" },
	count: { kind: "number" },
};

function draw(inputs, data = {}, context = {}) {
	const p = { ...data, ...inputs };
	const texts = [inputs.marks].flat(Infinity).filter((mark) => mark?.type === "text");
	const letters = splitLetters(texts, measurer(texts, context.invalidate));
	const line = markLines(inputs.path ?? [], p.precision)[0];
	const along = line ? walker(line) : walker({ points: [{ x: 0, y: 0 }, { x: 1, y: 0 }], closed: false });
	const spacing = Number(p.spacing) || 0, offset = Number(p.offset) || 0, bead = Math.max(0, Number(p.bead) || 0);
	const amounts = arrivals(texts, letters.length, inputs.typed, p.beadIn === "static" ? 0 : p.fade);
	const placed = letters.map((letter, i) => ({ letter, amount: amounts[i], ...along(offset + i * spacing) }));
	const letterMarks = placed.map(({ letter, amount, x, y, angle }) => {
		const mark = letterMark(letter, { x, middle: y });
		if (amount < 1) mark.opacity = amount;
		return p.orient === "tangent" ? { type: "group", x: 0, y: 0, rotation: (angle * 180) / Math.PI, originX: x, originY: y, marks: [mark] } : mark;
	});
	const corners = CORNERS[p.beadShape];
	const grow = p.beadIn === "grow";
	const ring = ({ letter, x, y, angle }, size = 1) => {
		const half = (bead * letter.fontSize * size) / 2;
		return corners ? cornerRing(corners, x, y, half, p.orient === "tangent" ? angle : 0) : circle(x, y, half, p.precision);
	};
	// Whole beads (and, growing, the ones still growing) merge into the strand; fading ones stand apart.
	const merged = bead > 0 ? placed.filter(({ amount }) => amount > 0 && (amount >= 1 || grow)).map((at) => ring(at, grow ? at.amount : 1)) : [];
	const fading = bead > 0 && !grow ? placed.filter(({ amount }) => amount > 0 && amount < 1) : [];
	const beads = [
		...(merged.length ? [{ type: "path", d: toD(unionRings(merged)), fill: p.beadFill, stroke: null, strokeWeight: 0 }] : []),
		...fading.map((at) => ({ type: "path", d: toD([[ring(at)]]), fill: p.beadFill, stroke: null, strokeWeight: 0, opacity: at.amount })),
	];
	return { marks: [...beads, ...letterMarks], beads, letters: letterMarks, count: letters.length };
}

// How far in (0–1) each of the `n` letters is, when `typed` (a typewriter's count with the next
// character's turn as a fraction) is wired: the letter at character position c is in by
// (typed − c) / fade, so it arrives over the first `fade` of its own turn. Positions count every
// character of the text marks, spaces and line breaks too, as the typewriter does. All 1 otherwise.
export function arrivals(texts, n, typed, fade) {
	const span = Number(fade) || 0;
	if (typed === undefined || !Number.isFinite(Number(typed)) || span <= 0) return Array(n).fill(1);
	const positions = [];
	let c = 0;
	for (const mark of texts) {
		for (const character of String(mark.text ?? "")) {
			if (character.trim()) positions.push(c);
			c++;
		}
	}
	return Array.from({ length: n }, (_, i) => {
		const at = positions[i] ?? i;
		return Math.min(1, Math.max(0, (Number(typed) - at) / Math.min(1, span)));
	});
}

// For a line, the point `s` points along it and the way it heads there (radians, 0 rightward, y down).
export function walker({ points, closed }) {
	const list = closed ? [...points, points[0]] : points;
	const at = [0];
	for (let i = 1; i < list.length; i++) at.push(at[i - 1] + Math.hypot(list[i].x - list[i - 1].x, list[i].y - list[i - 1].y));
	const length = at.at(-1);
	return (s) => {
		if (list.length < 2 || !(length > 0)) return { x: list[0]?.x ?? 0, y: list[0]?.y ?? 0, angle: 0 };
		if (closed) s = ((s % length) + length) % length;
		// The piece s falls on (the first or last one, carried on straight, when s is off an open line's end).
		let i = 1;
		while (i < list.length - 1 && at[i] < s) i++;
		while (i < list.length - 1 && at[i] - at[i - 1] <= 0) i++;
		const a = list[i - 1], b = list[i], span = at[i] - at[i - 1] || 1;
		const t = (s - at[i - 1]) / span;
		return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, angle: Math.atan2(b.y - a.y, b.x - a.x) };
	};
}

const circle = (cx, cy, radius, precision = 1) => {
	const pieces = Math.max(16, Math.min(96, Math.ceil((2 * Math.PI * radius) / Math.max(0.5, (precision || 1) * 2))));
	return Array.from({ length: pieces }, (_, k) => [cx + radius * Math.cos((2 * Math.PI * k) / pieces), cy + radius * Math.sin((2 * Math.PI * k) / pieces)]);
};

// Corners of the straight-sided bead shapes, a unit from the middle to each side (square) or tip (diamond).
const CORNERS = {
	square: [[-1, -1], [1, -1], [1, 1], [-1, 1]],
	diamond: [[0, -1], [1, 0], [0, 1], [-1, 0]],
};

// A shape's `corners` scaled by `half` points about its middle, turned `angle` radians.
const cornerRing = (corners, cx, cy, half, angle = 0) => {
	const cos = Math.cos(angle), sin = Math.sin(angle);
	return corners.map(([u, v]) => [cx + half * (u * cos - v * sin), cy + half * (u * sin + v * cos)]);
};

const r = (value) => Math.round(value * 100) / 100;
// A multipolygon as straight closed subpaths; holes wind opposite their outlines.
const toD = (geometry) =>
	geometry
		.flatMap((polygon) =>
			polygon.map((ring) => {
				const open = ring.length > 1 && ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1] ? ring.slice(0, -1) : ring;
				return open.length >= 3 ? `M${open.map(([x, y]) => `${r(x)} ${r(y)}`).join("L")}Z` : "";
			}),
		)
		.join("");

export const transform = (inputs, data, context) => draw({ ...data, ...inputs }, data, context);
