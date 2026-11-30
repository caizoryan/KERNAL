import { markLines } from "../../core/mark-rings.js";
import { unionRings } from "../../core/polygon-ops.js";
import { letterMark, measurer, splitLetters } from "../../core/text-letters.js";

// Strings text along a path, a bead behind every letter. The text marks wired into `marks` are split
// into their letters (spaces skipped, every line one after another) and set out along the first line
// of the `path` marks (a path, polygon, circle, line…, as trim reads them), `spacing` points from one
// letter's middle to the next, the first `offset` points along. `orient` "upright" keeps every letter
// standing straight; "tangent" turns each with the path. Past an open path's ends the letters carry
// on straight, the way it was heading; round a closed one they wrap.
//
// Behind each letter is a bead `bead` ems across (centred on the letter's middle) in `beadFill`: a
// circle, or with `beadShape` "square" a square (turned with the letter when `orient` is "tangent");
// where beads overlap they are merged into one outline, so a string of them reads as one bumpy
// strand. `marks` is the strand and the letters over it (in the text's own fill); `beads` and
// `letters` are each alone. Animating `offset` slides the text along the path; typing the text (a
// typewriter wired into the text node) grows the strand from the path's start.

export const id = "path-text";
export const icon = "./path-text.svg";

export const schema = {
	spacing: { kind: "number", default: 40, min: 0 },
	offset: { kind: "number", default: 0 },
	orient: { kind: "choice", options: ["upright", "tangent"], default: "upright" },
	bead: { kind: "number", default: 1.4, min: 0, step: 0.05, group: "style" },
	beadFill: { kind: "colour", default: "#c4c4c4", group: "style" },
	beadShape: { kind: "choice", options: ["circle", "square"], default: "circle", group: "style" },
	precision: { kind: "number", default: 1, min: 0.05 },
};

export const inputs = {
	marks: { kind: "marks", collect: true },
	path: { kind: "marks", collect: true },
	spacing: { kind: "number" },
	offset: { kind: "number" },
	bead: { kind: "number" },
	beadFill: { kind: "colour" },
};

export const outputs = {
	marks: { kind: "marks" },
	beads: { kind: "marks" },
	letters: { kind: "marks" },
	count: { kind: "number" },
};

export function transform(inputs, data = {}, context = {}) {
	const p = { ...data, ...inputs };
	const texts = [inputs.marks].flat(Infinity).filter((mark) => mark?.type === "text");
	const letters = splitLetters(texts, measurer(texts, context.invalidate));
	const line = markLines(inputs.path ?? [], p.precision)[0];
	const along = line ? walker(line) : walker({ points: [{ x: 0, y: 0 }, { x: 1, y: 0 }], closed: false });
	const spacing = Number(p.spacing) || 0, offset = Number(p.offset) || 0, bead = Math.max(0, Number(p.bead) || 0);
	const placed = letters.map((letter, i) => ({ letter, ...along(offset + i * spacing) }));
	const letterMarks = placed.map(({ letter, x, y, angle }) => {
		const mark = letterMark(letter, { x, middle: y });
		return p.orient === "tangent" ? { type: "group", x: 0, y: 0, rotation: (angle * 180) / Math.PI, originX: x, originY: y, marks: [mark] } : mark;
	});
	const square = p.beadShape === "square";
	const rings = bead > 0
		? placed.map(({ letter, x, y, angle }) => {
				const half = (bead * letter.fontSize) / 2;
				return square ? squareRing(x, y, half, p.orient === "tangent" ? angle : 0) : circle(x, y, half, p.precision);
			})
		: [];
	const beads = rings.length ? [{ type: "path", d: toD(unionRings(rings)), fill: p.beadFill, stroke: null, strokeWeight: 0 }] : [];
	return { marks: [...beads, ...letterMarks], beads, letters: letterMarks, count: letters.length };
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

// A square `half` points from its middle to each side, turned `angle` radians.
const squareRing = (cx, cy, half, angle = 0) => {
	const cos = Math.cos(angle), sin = Math.sin(angle);
	return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [cx + half * (u * cos - v * sin), cy + half * (u * sin + v * cos)]);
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
