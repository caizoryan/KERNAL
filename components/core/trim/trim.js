// Trim converts its wired vector geometry into new Marks.
import { inputsOf } from "@lp/sdk/schema.js";
import { markLines, memoMarkGeometry } from "@lp/sdk/mark-rings.js";

// The lines of the marks wired in, drawn only from `start` to `end`: fractions (0–1) of each
// line's length, so animating `end` from 0 to 1 draws a line on, and `start` from 0 to 1 draws it
// off. `offset` (a fraction too) slides the drawn part along: round a closed line it wraps past
// where the line starts, along an open one it is cut off at the ends.
//
// Every line the marks draw counts (as markLines reads them): paths (each subpath its own line),
// polygons, rects, circles, lines, with group transforms baked in; curves are cut into pieces at
// most `precision` long. `mode` "each" trims every line by its own length, so all draw at once;
// "together" lays the lines end to end, in drawing order, and trims that one long line, so they
// draw one after another.
//
// It outputs one path mark of open subpaths (a closed line drawn whole stays closed) in its own
// `stroke`, `strokeWeight`, `lineCap` and `lineJoin`, with no fill. Text and images are left out.

export const icon = "./trim.svg";

export const schema = {
	start: { kind: "number", default: 0, min: 0, max: 1, step: 0.01 },
	end: { kind: "number", default: 1, min: 0, max: 1, step: 0.01 },
	offset: { kind: "number", default: 0, step: 0.01 },
	mode: { kind: "choice", options: ["each", "together"], default: "each" },
	precision: { kind: "number", default: 1, min: 0.05 },
	stroke: { kind: "colour", default: "black", group: "Style" },
	strokeWeight: { kind: "number", default: 2, min: 0, group: "Style" },
	lineCap: { kind: "choice", options: ["butt", "round", "square"], default: "round", group: "Style" },
	lineJoin: { kind: "choice", options: ["miter", "round", "bevel"], default: "round", group: "Style" },
};

export const inputs = inputsOf(schema, { marks: { kind: "marks", collect: true } });

export const outputs = { marks: { kind: "marks" } };

export function transform(inputs, data = {}) {
	const p = { ...data, ...inputs };
	const d = trimmed(p.marks, p);
	const mark = { type: "path", d, fill: null, stroke: p.stroke, strokeWeight: p.strokeWeight, lineCap: p.lineCap, lineJoin: p.lineJoin };
	return { marks: [mark] };
}

const measuredLines = memoMarkGeometry((marks, precision) => markLines(marks, precision).map(measured).filter((line) => line.length > 0));

// The drawn part of the marks' lines as a `d` ("" when nothing shows).
export function trimmed(marks, { start = 0, end = 1, offset = 0, mode = "each", precision = 1 } = {}) {
	const lines = measuredLines(marks, precision);
	const from = clamp01(Math.min(start, end)), to = clamp01(Math.max(start, end));
	if (to <= from || !lines.length) return "";
	if (mode !== "together") return lines.map((line) => draw(line, from * line.length, to * line.length, offset * line.length)).join("");
	// Together: one long line, each piece drawing the part of the span that falls on it.
	const total = lines.reduce((sum, line) => sum + line.length, 0);
	const shift = offset * total;
	let at = 0;
	return lines
		.map((line) => {
			const lineStart = at;
			at += line.length;
			const a = from * total + shift - lineStart, b = to * total + shift - lineStart;
			return draw({ ...line, closed: false }, Math.max(0, a), Math.min(line.length, b), 0);
		})
		.join("");
}

const clamp01 = (value) => Math.min(1, Math.max(0, Number(value) || 0));

// A line's points (a closed one ending where it starts) with the distance along it to each.
function measured({ points, closed }) {
	const list = closed ? [...points, points[0]] : points;
	const at = [0];
	for (let i = 1; i < list.length; i++) at.push(at[i - 1] + Math.hypot(list[i].x - list[i - 1].x, list[i].y - list[i - 1].y));
	return { points: list, at, length: at.at(-1), closed };
}

// The subpath from distance a to b along the line, slid by `shift`: wrapping round a closed line,
// clipped to an open one's ends.
function draw(line, a, b, shift) {
	if (b - a <= 1e-9) return "";
	if (line.closed && b - a >= line.length - 1e-9) return toD(line.points.slice(0, -1), true);
	let from = a + shift, to = b + shift;
	if (!line.closed) {
		from = Math.max(0, from);
		to = Math.min(line.length, to);
		return to > from ? toD(slice(line, from, to)) : "";
	}
	from = ((from % line.length) + line.length) % line.length;
	to = from + (b - a);
	// Past the end of a closed line the drawing carries on from its start.
	if (to <= line.length) return toD(slice(line, from, to));
	return toD([...slice(line, from, line.length), ...slice(line, 0, to - line.length).slice(1)]);
}

// The points of the line between distances a and b (a ≤ b), its ends cut in.
function slice({ points, at }, a, b) {
	const pointAt = (s) => {
		let i = 1;
		while (i < at.length - 1 && at[i] < s) i++;
		const span = at[i] - at[i - 1] || 1;
		const t = Math.min(1, Math.max(0, (s - at[i - 1]) / span));
		return { x: points[i - 1].x + (points[i].x - points[i - 1].x) * t, y: points[i - 1].y + (points[i].y - points[i - 1].y) * t };
	};
	const inside = points.filter((_, i) => at[i] > a && at[i] < b);
	return [pointAt(a), ...inside, pointAt(b)];
}

const r = (value) => Math.round(value * 100) / 100;
const toD = (points, closed = false) => (points.length < 2 ? "" : `M${points.map(({ x, y }) => `${r(x)} ${r(y)}`).join("L")}${closed ? "Z" : ""}`);
