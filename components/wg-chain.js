import { markShapes } from "../core/mark-rings.js";
import { draw } from "./wg-person/person-geometry.js";
import { schema as personSchema } from "./wg-person/wg-person.js";

// A chain of people holding hands along a line. The person is the path `d` wired into `path`
// (wg-person's `d`); the line is the first line, path, polygon, rect or circle wired into `line`
// (curves cut into pieces; closed shapes closed, an open path left open).
//
// Each person is laid hand to hand: from where the last one's right hand ended, the next one's
// right hand lands on the line `span` further on, measured straight (a chord), so neighbours'
// hands meet exactly however the line bends. `span` is the person's width (`path`'s leftmost to
// rightmost point) times `size`, plus `gap` (negative overlaps the hands). Each person is turned to
// lie along their chord, with the point `baseline` down from the top of `path` (0: wg-person's
// shoulder line) on the line; `flip` stands them on the line's other side. The chain starts
// `offset` points along the line (wire a time into it to walk them) and stops when the next person
// would run past its end, or after `max` people (0: as many as fit).
//
// `marks` is a group per person (moved and rotated) holding a path mark, so shape components
// (union, intersections) read it with the turns applied. `count` outputs how many were placed.

export const id = "wg-chain";
export const icon = "./icons/wg-chain.svg";

const defaultPerson = draw(Object.fromEntries(Object.entries(personSchema).map(([key, field]) => [key, field.default]))).d;

export const schema = {
	path: { kind: "string", default: defaultPerson },
	size: { kind: "number", default: 0.5, min: 0, step: 0.05 },
	gap: { kind: "number", default: 0 },
	baseline: { kind: "number", default: 0 },
	offset: { kind: "number", default: 0, min: 0 },
	max: { kind: "number", default: 0, min: 0 },
	flip: { kind: "choice", options: ["no", "yes"], default: "no" },
	fill: { kind: "colour", default: "black", group: "style" },
	stroke: { kind: "colour", default: null, group: "style" },
	strokeWeight: { kind: "number", default: 0, min: 0, group: "style" },
};

export const inputs = {
	...Object.fromEntries(Object.entries(schema).map(([key, field]) => [key, { kind: field.kind }])),
	line: { kind: "marks", collect: true },
};

export const outputs = { marks: { kind: "marks" }, count: { kind: "number" } };

export function transform(inputs, data = {}) {
	const p = { ...data, ...inputs };
	const d = String(p.path ?? "");
	const line = polyline([p.line ?? []].flat(Infinity));
	const extent = xExtent(d);
	const size = Math.max(0, Number(p.size) || 0);
	const span = extent ? (extent.max - extent.min) * size + (Number(p.gap) || 0) : 0;
	const flip = p.flip === "yes" ? -1 : 1;
	const limit = Math.max(0, Math.floor(Number(p.max) || 0)) || Infinity;
	const marks = [];
	if (line.length >= 2 && span > 1e-6) {
		let at = pointAlong(line, Math.max(0, Number(p.offset) || 0));
		while (at && marks.length < limit) {
			const next = chordEnd(line, at, span);
			if (!next) break;
			marks.push({
				type: "group",
				x: at.x,
				y: at.y,
				rotation: (Math.atan2(next.y - at.y, next.x - at.x) * 180) / Math.PI,
				scale: size,
				scaleY: flip,
				marks: [{ type: "path", d, x: -extent.min, y: -(Number(p.baseline) || 0), fill: p.fill, stroke: p.stroke, strokeWeight: p.strokeWeight }],
			});
			at = next;
		}
	}
	return { marks, count: marks.length };
}

// The first usable line among the marks, as points: a line mark's own points, otherwise the first
// shape's outline.
export function polyline(marks) {
	for (const mark of marks) {
		if (mark?.type === "line" && mark.points?.length >= 2) return dedupe(mark.points);
		if (mark?.type === "group") {
			const inner = polyline((mark.marks ?? []).flat(Infinity));
			if (inner.length >= 2 && !hasTransform(mark)) return inner;
		}
	}
	for (const { mark, rings } of markShapes(marks, 2)) {
		const points = dedupe(rings[0].map(([x, y]) => ({ x, y })));
		const closed = mark.type !== "path" || /z/i.test(mark.d ?? "");
		if (closed && points.length > 2) points.push(points[0]);
		if (points.length >= 2) return points;
	}
	return [];
}

const hasTransform = (g) => g.x || g.y || g.rotation || g.matrix || (g.scale ?? 1) !== 1 || (g.scaleX ?? 1) !== 1 || (g.scaleY ?? 1) !== 1;

function dedupe(points) {
	const out = [];
	for (const { x, y } of points) {
		const last = out.at(-1);
		if (Number.isFinite(x) && Number.isFinite(y) && (!last || Math.hypot(x - last.x, y - last.y) > 1e-6)) out.push({ x, y });
	}
	return out;
}

// How far the path reaches left and right; null for a path with no outline.
function xExtent(d) {
	const xs = markShapes([{ type: "path", d }], 1).flatMap(({ rings }) => rings.flatMap((ring) => ring.map(([x]) => x)));
	return xs.length ? { min: Math.min(...xs), max: Math.max(...xs) } : null;
}

// The point `distance` along the line, as { x, y, segment, t }; null past its end.
function pointAlong(line, distance) {
	let left = distance;
	for (let i = 0; i < line.length - 1; i++) {
		const a = line[i];
		const b = line[i + 1];
		const length = Math.hypot(b.x - a.x, b.y - a.y);
		if (left <= length) {
			const t = length ? left / length : 0;
			return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, segment: i, t };
		}
		left -= length;
	}
	return null;
}

// The first point further along the line than `from` that is `span` from it in a straight line;
// null when the line ends first. Starting inside that circle, each segment is left through it at
// the larger root of |a + s(b - a) - from| = span.
function chordEnd(line, from, span) {
	for (let i = from.segment; i < line.length - 1; i++) {
		const a = line[i];
		const b = line[i + 1];
		const e = { x: b.x - a.x, y: b.y - a.y };
		const f = { x: a.x - from.x, y: a.y - from.y };
		const qa = e.x * e.x + e.y * e.y;
		if (!(qa > 1e-12)) continue;
		const qb = 2 * (f.x * e.x + f.y * e.y);
		const qc = f.x * f.x + f.y * f.y - span * span;
		const disc = qb * qb - 4 * qa * qc;
		if (disc < 0) continue;
		const s = (-qb + Math.sqrt(disc)) / (2 * qa);
		const start = i === from.segment ? from.t : 0;
		if (s >= start - 1e-9 && s <= 1 + 1e-9) {
			const t = Math.min(1, Math.max(start, s));
			return { x: a.x + e.x * t, y: a.y + e.y * t, segment: i, t };
		}
	}
	return null;
}
