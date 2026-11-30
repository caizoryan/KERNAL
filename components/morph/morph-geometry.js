// Morph's geometry (DOM-free): shapes flattened to parts of cubic Béziers, and the blend of two
// shapes at a fraction. A *shape* is what one collected mark draws; a *part* is one painted
// path of it (fill, stroke, …) with its subpaths as flat number lists:
//   subpath = { pts: [x0, y0, (c1x, c1y, c2x, c2y, x, y) × n], closed }
// Group transforms are baked into the numbers; arcs, quads and lines become cubics.

import { applyMatrix, groupMatrix, IDENTITY, matrixScale, multiply, translation } from "../../core/handles.js";
import { absoluteSegments } from "../../core/path-edit.js";
import { parseColour, toHex } from "../../core/colour.js";

const round = (value) => Number(value.toFixed(3));
const lerp = (a, b, f) => a + (b - a) * f;

// ---- Reading a mark into parts --------------------------------------------------------------

const KINDS = new Set(["path", "polygon", "group"]);
export const accepts = (mark) => !!mark && typeof mark === "object" && KINDS.has(mark.type);

// Cubic pieces (≤ 90° each) for an SVG arc from `from`: [[c1x, c1y, c2x, c2y, x, y]].
export function arcToCubics(from, [rx, ry, rotation, large, sweep, x, y]) {
	rx = Math.abs(rx);
	ry = Math.abs(ry);
	if (!rx || !ry || (from.x === x && from.y === y)) return [[from.x, from.y, x, y, x, y]];
	const phi = (rotation * Math.PI) / 180;
	const [cos, sin] = [Math.cos(phi), Math.sin(phi)];
	const [hx, hy] = [(from.x - x) / 2, (from.y - y) / 2];
	const [x1, y1] = [cos * hx + sin * hy, -sin * hx + cos * hy];
	const lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
	if (lambda > 1) (rx *= Math.sqrt(lambda)), (ry *= Math.sqrt(lambda));
	const numerator = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
	const denominator = rx * rx * y1 * y1 + ry * ry * x1 * x1;
	const coef = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, numerator / denominator));
	const [cx1, cy1] = [(coef * rx * y1) / ry, (-coef * ry * x1) / rx];
	const [cx, cy] = [cos * cx1 - sin * cy1 + (from.x + x) / 2, sin * cx1 + cos * cy1 + (from.y + y) / 2];
	const theta1 = Math.atan2((y1 - cy1) / ry, (x1 - cx1) / rx);
	let delta = Math.atan2((-y1 - cy1) / ry, (-x1 - cx1) / rx) - theta1;
	if (!sweep && delta > 0) delta -= 2 * Math.PI;
	if (sweep && delta < 0) delta += 2 * Math.PI;
	const pieces = Math.max(1, Math.ceil(Math.abs(delta) / (Math.PI / 2) - 1e-9));
	const step = delta / pieces;
	const k = (4 / 3) * Math.tan(step / 4);
	const point = (a) => [cx + cos * rx * Math.cos(a) - sin * ry * Math.sin(a), cy + sin * rx * Math.cos(a) + cos * ry * Math.sin(a)];
	const slope = (a) => [-cos * rx * Math.sin(a) - sin * ry * Math.cos(a), -sin * rx * Math.sin(a) + cos * ry * Math.cos(a)];
	const out = [];
	for (let i = 0; i < pieces; i++) {
		const [a, b] = [theta1 + step * i, theta1 + step * (i + 1)];
		const [p0, p1, d0, d1] = [point(a), point(b), slope(a), slope(b)];
		out.push([p0[0] + k * d0[0], p0[1] + k * d0[1], p1[0] - k * d1[0], p1[1] - k * d1[1], i === pieces - 1 ? x : p1[0], i === pieces - 1 ? y : p1[1]]);
	}
	return out;
}

// A path `d` as subpaths of cubics (a line is a cubic with its controls on the ends; a closed
// subpath always ends back on its start).
export function dToSubpaths(d) {
	const subs = [];
	let current = null;
	let at = { x: 0, y: 0 };
	let start = at;
	const flush = () => {
		if (current && current.pts.length > 2) subs.push(current);
		current = null;
	};
	const begin = () => (current ??= { pts: [at.x, at.y], closed: false });
	const cubic = (c) => {
		begin().pts.push(...c);
		at = { x: c[4], y: c[5] };
	};
	const line = (x, y) => cubic([at.x, at.y, x, y, x, y]);
	for (const { command, args } of absoluteSegments(d)) {
		if (command === "M") {
			flush();
			at = start = { x: args[0], y: args[1] };
		} else if (command === "Z") {
			if (current) {
				if (at.x !== start.x || at.y !== start.y) line(start.x, start.y);
				current.closed = true;
			}
			flush();
			at = start;
		} else if (command === "L") line(args[0], args[1]);
		else if (command === "C") cubic(args);
		else if (command === "Q") {
			const [qx, qy, x, y] = args;
			cubic([at.x + (2 / 3) * (qx - at.x), at.y + (2 / 3) * (qy - at.y), x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), x, y]);
		} else if (command === "A") for (const c of arcToCubics(at, args)) cubic(c);
	}
	flush();
	return subs;
}

const rectD = ({ x = 0, y = 0, width = 0, height = 0, cornerRadius = 0 }) => {
	const r = Math.min(Math.max(0, cornerRadius), Math.abs(width) / 2, Math.abs(height) / 2);
	if (!(r > 0)) return `M${x} ${y}L${x + width} ${y}L${x + width} ${y + height}L${x} ${y + height}Z`;
	const [x1, y1] = [x + width, y + height];
	return `M${x + r} ${y}L${x1 - r} ${y}A${r} ${r} 0 0 1 ${x1} ${y + r}L${x1} ${y1 - r}A${r} ${r} 0 0 1 ${x1 - r} ${y1}L${x + r} ${y1}A${r} ${r} 0 0 1 ${x} ${y1 - r}L${x} ${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;
};

const pointsD = (points = [], closed) => (points.length ? `M${points.map((p) => `${p.x} ${p.y}`).join("L")}${closed ? "Z" : ""}` : "");

// A mark's outline `d` in its own coordinates (null if it has none), and whether it is moved by
// its own x, y (paths only; the other marks' coordinates are absolute).
function outlineOf(mark) {
	if (mark.type === "path") return { d: String(mark.d ?? ""), move: [mark.x ?? 0, mark.y ?? 0] };
	if (mark.type === "polygon") return { d: pointsD(mark.points, true) };
	if (mark.type === "rect") return { d: rectD(mark) };
	if (mark.type === "quad") return { d: pointsD(mark.points?.slice(0, 4), true) };
	if (mark.type === "line") return { d: pointsD(mark.points, false) };
	if (mark.type === "circle") {
		const { x = 0, y = 0, radius: r = 0 } = mark;
		return { d: `M${x - r} ${y}A${r} ${r} 0 0 1 ${x + r} ${y}A${r} ${r} 0 0 1 ${x - r} ${y}Z` };
	}
	return null;
}

const bake = (subs, m) =>
	subs.map(({ pts, closed }) => {
		const out = [];
		for (let i = 0; i < pts.length; i += 2) {
			const p = applyMatrix(m, { x: pts[i], y: pts[i + 1] });
			out.push(p.x, p.y);
		}
		return { pts: out, closed };
	});

// A shape (a mark) as parts in paint order, group transforms baked in. Marks that draw no outline
// (text, images, …) have no parts.
export function shapeParts(mark, matrix = IDENTITY, opacity = 1, out = []) {
	if (!mark || typeof mark !== "object") return out;
	const alpha = opacity * (mark.opacity ?? 1);
	if (mark.type === "group") {
		const m = multiply(matrix, groupMatrix(mark));
		for (const child of (mark.marks ?? []).flat(Infinity)) shapeParts(child, m, alpha, out);
		return out;
	}
	const outline = outlineOf(mark);
	if (!outline) return out;
	const m = outline.move ? multiply(matrix, translation(...outline.move)) : matrix;
	const subs = bake(dToSubpaths(outline.d), m);
	if (!subs.length) return out;
	out.push({
		subs,
		fill: mark.type === "line" ? null : (mark.fill ?? null),
		stroke: mark.stroke ?? null,
		strokeWeight: (mark.strokeWeight ?? 1) * matrixScale(matrix),
		opacity: alpha,
		lineJoin: mark.lineJoin,
		lineCap: mark.lineCap,
	});
	return out;
}

// The shapes a list of marks (as an input collects them) makes: one per accepted top-level mark.
export const shapesOf = (marks) => (marks ?? []).flat(Infinity).filter(accepts).map((mark) => shapeParts(mark));

// ---- Subpath alignment ----------------------------------------------------------------------

const curveCount = (sub) => (sub.pts.length - 2) / 6;
const anchorsOf = (sub) => [[sub.pts[0], sub.pts[1]], ...Array.from({ length: curveCount(sub) }, (_, i) => [sub.pts[2 + i * 6 + 4], sub.pts[2 + i * 6 + 5]])];

export function centroidOf(subs) {
	let [x, y, n] = [0, 0, 0];
	for (const sub of subs) {
		const anchors = anchorsOf(sub);
		// A closed subpath's last anchor is its first again.
		for (const a of sub.closed ? anchors.slice(0, -1) : anchors) (x += a[0]), (y += a[1]), n++;
	}
	return n ? { x: x / n, y: y / n } : { x: 0, y: 0 };
}

export const collapsed = (sub, { x, y }) => ({ pts: sub.pts.map((_, i) => (i % 2 ? y : x)), closed: sub.closed });

const close = (sub) => {
	if (sub.closed) return sub;
	const [x, y] = [sub.pts.at(-2), sub.pts.at(-1)];
	const [sx, sy] = [sub.pts[0], sub.pts[1]];
	return { pts: [...sub.pts, x, y, sx, sy, sx, sy], closed: true };
};

const curveLength = (p0, c) => Math.hypot(c[0] - p0[0], c[1] - p0[1]) + Math.hypot(c[2] - c[0], c[3] - c[1]) + Math.hypot(c[4] - c[2], c[5] - c[3]);

// The subpath with its longest curve cut in two at t = 0.5 (de Casteljau), the shape unchanged.
export function splitLongest(sub) {
	const n = curveCount(sub);
	let [best, longest] = [0, -1];
	for (let i = 0; i < n; i++) {
		const p0 = i === 0 ? sub.pts.slice(0, 2) : sub.pts.slice(2 + (i - 1) * 6 + 4, 2 + (i - 1) * 6 + 6);
		const length = curveLength(p0, sub.pts.slice(2 + i * 6, 8 + i * 6));
		if (length > longest) (longest = length), (best = i);
	}
	const at = 2 + best * 6;
	const p0 = best === 0 ? sub.pts.slice(0, 2) : sub.pts.slice(at - 2, at);
	const [c1, c2, p1] = [sub.pts.slice(at, at + 2), sub.pts.slice(at + 2, at + 4), sub.pts.slice(at + 4, at + 6)];
	const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
	const [a, b, c] = [mid(p0, c1), mid(c1, c2), mid(c2, p1)];
	const [ab, bc] = [mid(a, b), mid(b, c)];
	const m = mid(ab, bc);
	const pts = [...sub.pts.slice(0, at), ...a, ...ab, ...m, ...bc, ...c, ...p1, ...sub.pts.slice(at + 6)];
	return { pts, closed: sub.closed };
}

const grownTo = (sub, count) => {
	while (curveCount(sub) < count) sub = splitLongest(sub);
	return sub;
};

const reversed = (sub) => {
	const n = curveCount(sub);
	const pts = [sub.pts[sub.pts.length - 2], sub.pts[sub.pts.length - 1]];
	for (let i = n - 1; i >= 0; i--) {
		const at = 2 + i * 6;
		const from = i === 0 ? sub.pts.slice(0, 2) : sub.pts.slice(at - 2, at);
		pts.push(sub.pts[at + 2], sub.pts[at + 3], sub.pts[at], sub.pts[at + 1], from[0], from[1]);
	}
	return { pts, closed: sub.closed };
};

// A closed subpath started at its k-th anchor.
const rotated = (sub, k) => {
	if (!k) return sub;
	const n = curveCount(sub);
	const curves = Array.from({ length: n }, (_, i) => sub.pts.slice(2 + i * 6, 8 + i * 6));
	const anchors = anchorsOf(sub);
	return { pts: [...anchors[k], ...curves.slice(k).flat(), ...curves.slice(0, k).flat()], closed: true };
};

const distance = (a, b) => {
	const [x, y] = [anchorsOf(a), anchorsOf(b)];
	let sum = 0;
	for (let i = 0; i < x.length; i++) sum += (x[i][0] - y[i][0]) ** 2 + (x[i][1] - y[i][1]) ** 2;
	return sum;
};

// Two subpaths with the same number of curves, the second started and wound (closed ones) or
// wound (open ones) so its anchors sit nearest the first's.
export function alignSubpaths(a, b) {
	const closed = a.closed || b.closed;
	[a, b] = [closed ? close(a) : a, closed ? close(b) : b];
	const n = Math.max(curveCount(a), curveCount(b));
	[a, b] = [grownTo(a, n), grownTo(b, n)];
	let best = b;
	let cost = distance(a, b);
	for (const wound of [b, reversed(b)]) {
		for (let k = 0; k < (closed ? n : 1); k++) {
			const candidate = closed ? rotated(wound, k) : wound;
			const c = distance(a, candidate);
			if (c < cost - 1e-9) (cost = c), (best = candidate);
		}
	}
	return [a, best];
}

// ---- Styles ---------------------------------------------------------------------------------

const NAMES = { black: "#000000", white: "#ffffff", red: "#ff0000", green: "#008000", blue: "#0000ff", yellow: "#ffff00", orange: "#ffa500", purple: "#800080", pink: "#ffc0cb", gray: "#808080", grey: "#808080", transparent: "#00000000" };
const colourOf = (value) => (typeof value === "string" ? parseColour(NAMES[value.trim().toLowerCase()] ?? value) : null);

// Two paints blended in RGB. null fades from/to the other colour's alpha; a paint that cannot be
// read (a gradient, say) switches at the half.
export function lerpPaint(a, b, f) {
	if (a == null && b == null) return null;
	if (a === b) return a;
	const [ca, cb] = [a == null ? null : colourOf(a), b == null ? null : colourOf(b)];
	if ((a != null && !ca) || (b != null && !cb)) return f < 0.5 ? a : b;
	const [from, to] = [ca ?? { ...cb, a: 0 }, cb ?? { ...ca, a: 0 }];
	return toHex({ r: lerp(from.r, to.r, f), g: lerp(from.g, to.g, f), b: lerp(from.b, to.b, f), a: lerp(from.a ?? 1, to.a ?? 1, f) });
}

// ---- Blending -------------------------------------------------------------------------------

const withSubs = (part, subs, opacity = part.opacity) => ({ ...part, subs, opacity });

// Two parts prepared for blending: matching subpaths of equal curve counts, aligned.
export function preparePair(pa, pb) {
	if (!pa || !pb) {
		const present = pa ?? pb;
		const c = centroidOf(present.subs);
		const ghost = withSubs(present, present.subs.map((sub) => collapsed(sub, c)), 0);
		return preparePair(pa ?? ghost, pb ?? ghost);
	}
	const count = Math.max(pa.subs.length, pb.subs.length);
	const [as, bs] = [[], []];
	for (let i = 0; i < count; i++) {
		let [sa, sb] = [pa.subs[i], pb.subs[i]];
		if (!sa) sa = collapsed(sb, centroidOf([sb]));
		if (!sb) sb = collapsed(sa, centroidOf([sa]));
		const [x, y] = alignSubpaths(sa, sb);
		as.push(x);
		bs.push(y);
	}
	return { a: withSubs(pa, as), b: withSubs(pb, bs) };
}

// Shapes (lists of parts) prepared: parts paired by index, an unpaired part growing from (or
// collapsing to) its own centroid while it fades.
export function prepareShapes(sa, sb) {
	const count = Math.max(sa.length, sb.length);
	return Array.from({ length: count }, (_, i) => preparePair(sa[i], sb[i]));
}

export function blendPair({ a, b }, f) {
	const subs = a.subs.map((sa, i) => ({ pts: sa.pts.map((v, j) => lerp(v, b.subs[i].pts[j], f)), closed: sa.closed }));
	const [stroked, otherStroked] = [a.stroke != null, b.stroke != null];
	const [wa, wb] = [stroked || !otherStroked ? a.strokeWeight : b.strokeWeight, otherStroked || !stroked ? b.strokeWeight : a.strokeWeight];
	return {
		subs,
		fill: lerpPaint(a.fill, b.fill, f),
		stroke: lerpPaint(a.stroke, b.stroke, f),
		strokeWeight: lerp(wa, wb, f),
		opacity: lerp(a.opacity, b.opacity, f),
		lineJoin: f < 0.5 ? a.lineJoin : b.lineJoin,
		lineCap: f < 0.5 ? a.lineCap : b.lineCap,
	};
}

// ---- Output ---------------------------------------------------------------------------------

export function subpathD({ pts, closed }) {
	let d = `M${round(pts[0])} ${round(pts[1])}`;
	for (let i = 2; i < pts.length; i += 6) d += `C${pts.slice(i, i + 6).map(round).join(" ")}`;
	return d + (closed ? "Z" : "");
}

export function partMark(part) {
	const mark = { type: "path", d: part.subs.map(subpathD).join(""), fill: part.fill, stroke: part.stroke, strokeWeight: round(part.strokeWeight) };
	if (part.opacity !== 1) mark.opacity = round(part.opacity);
	if (part.lineJoin) mark.lineJoin = part.lineJoin;
	if (part.lineCap) mark.lineCap = part.lineCap;
	return mark;
}

// The marks to blend: `count` shapes, and `at(t)` the blended marks (one group of paths).
// t runs 0..count, wrapping (count is shape 0 again); an integer t is that shape as read. The
// prepared pairs are kept, so animating t does not normalise again.
export function createMorph(marks) {
	const shapes = shapesOf(marks);
	const count = shapes.length;
	const pairs = new Map();
	const pair = (i) => {
		if (!pairs.has(i)) pairs.set(i, prepareShapes(shapes[i], shapes[(i + 1) % count]));
		return pairs.get(i);
	};
	const group = (paths) => (paths.length ? [{ type: "group", marks: paths }] : []);
	return {
		count,
		at(t) {
			if (!count) return [];
			t = Number.isFinite(Number(t)) ? Number(t) : 0;
			const wrapped = ((t % count) + count) % count;
			const i = Math.floor(wrapped + 1e-9) % count;
			const f = wrapped - Math.floor(wrapped + 1e-9);
			if (count === 1 || Math.abs(f) < 1e-9) return group(shapes[i].map(partMark));
			return group(pair(i).map((p) => partMark(blendPair(p, f))));
		},
	};
}
