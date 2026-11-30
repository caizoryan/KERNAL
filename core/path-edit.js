// Editing a path's points by hand. A path `d` is first made absolute (M L C Q A Z only: H and V
// become L, S and T spell out their reflected control point, relative commands become absolute) so
// each point is two numbers that move on their own without shifting the points after it.

const ARGS = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
const NUMBER = /-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi;

// d → [{ command, args }] in absolute M L C Q A Z.
export function absoluteSegments(d) {
	const segments = [];
	let at = { x: 0, y: 0 };
	let start = at;
	let control = null; // the last C or Q control point, for S and T to reflect
	for (const [, letter, text] of String(d).matchAll(/([MLHVCSQTAZ])([^MLHVCSQTAZ]*)/gi)) {
		const command = letter.toUpperCase();
		const relative = letter !== command;
		if (command === "Z") {
			segments.push({ command: "Z", args: [] });
			at = start;
			control = null;
			continue;
		}
		const numbers = (text.match(NUMBER) ?? []).map(Number);
		for (let i = 0; i + ARGS[command] <= numbers.length; i += ARGS[command]) {
			const n = numbers.slice(i, i + ARGS[command]);
			const p = (x, y) => (relative ? [at.x + x, at.y + y] : [x, y]);
			const reflected = () => (control ? [2 * at.x - control[0], 2 * at.y - control[1]] : [at.x, at.y]);
			let segment;
			if (command === "M") segment = { command: i === 0 ? "M" : "L", args: p(n[0], n[1]) };
			else if (command === "L" || command === "T") segment = command === "L" ? { command: "L", args: p(n[0], n[1]) } : { command: "Q", args: [...reflected(), ...p(n[0], n[1])] };
			else if (command === "H") segment = { command: "L", args: [relative ? at.x + n[0] : n[0], at.y] };
			else if (command === "V") segment = { command: "L", args: [at.x, relative ? at.y + n[0] : n[0]] };
			else if (command === "C") segment = { command: "C", args: [...p(n[0], n[1]), ...p(n[2], n[3]), ...p(n[4], n[5])] };
			else if (command === "S") segment = { command: "C", args: [...reflected(), ...p(n[0], n[1]), ...p(n[2], n[3])] };
			else if (command === "Q") segment = { command: "Q", args: [...p(n[0], n[1]), ...p(n[2], n[3])] };
			else segment = { command: "A", args: [...n.slice(0, 5), ...p(n[5], n[6])] };
			segments.push(segment);
			const { args } = segment;
			at = { x: args.at(-2), y: args.at(-1) };
			if (segment.command === "M") start = at;
			control = segment.command === "C" ? args.slice(2, 4) : segment.command === "Q" ? args.slice(0, 2) : null;
		}
	}
	return segments;
}

const round = (value) => Number(value.toFixed(3));
export const formatSegments = (segments) => segments.map(({ command, args }) => command + args.map(round).join(" ")).join("");

// The points a hand can move: each segment's end point is an `anchor`, C and Q control points are
// `control`. `segment` and `index` say which two args hold it.
export function pathHandles(d) {
	const handles = [];
	absoluteSegments(d).forEach(({ command, args }, segment) => {
		if (command === "Z") return;
		const end = command === "A" ? 5 : args.length - 2;
		for (let index = command === "A" ? 5 : 0; index <= end; index += 2)
			handles.push({ segment, index, x: args[index], y: args[index + 1], kind: index === end ? "anchor" : "control" });
	});
	return handles;
}

// d with one point moved by (dx, dy), written absolute. Moving an anchor carries the control points
// touching it (its own incoming one and the next segment's outgoing one) so curves keep their shape.
export function movePathPoint(d, { segment, index }, dx, dy) {
	const segments = absoluteSegments(d).map(({ command, args }) => ({ command, args: [...args] }));
	const shift = (s, i) => {
		if (!segments[s]) return;
		segments[s].args[i] += dx;
		segments[s].args[i + 1] += dy;
	};
	shift(segment, index);
	const { command, args } = segments[segment] ?? {};
	const anchor = command && command !== "A" && index === args.length - 2;
	if (anchor) {
		if (command === "C") shift(segment, 2);
		if (segments[segment + 1]?.command === "C") shift(segment + 1, 0);
	}
	return formatSegments(segments);
}

// d scaled by (sx, sy) about (cx, cy), written absolute: every point is carried, an arc's radii
// stretch with it, and a flip on one axis (sx·sy < 0) reverses an arc's sweep so it bulges the
// same way. An arc tilted by its own rotation is stretched along its axes, not the page's, so a
// non-uniform scale of a tilted arc is only close.
export function scalePath(d, sx, sy, cx = 0, cy = 0) {
	const point = (x, y) => [cx + (x - cx) * sx, cy + (y - cy) * sy];
	return formatSegments(
		absoluteSegments(d).map(({ command, args }) => {
			if (command === "A") {
				const [rx, ry, rotation, large, sweep, x, y] = args;
				return { command, args: [rx * Math.abs(sx), ry * Math.abs(sy), rotation, large, sx * sy < 0 ? 1 - sweep : sweep, ...point(x, y)] };
			}
			const out = [];
			for (let i = 0; i < args.length; i += 2) out.push(...point(args[i], args[i + 1]));
			return { command, args: out };
		}),
	);
}

// ── Point editing ────────────────────────────────────────────────────────────────────────────────
// The functions below read a path as subpaths: a start point and a run of edges (each the L, C, Q
// or A segment that ends at the next anchor), closed with Z or open. A closed subpath whose last edge
// comes back to its start (the usual way a shape is drawn) is `wrap`ped: that last end is the start
// Anchor again, not an Anchor of its own. Each one still answers to `{ segment, index }` into
// `absoluteSegments(d)`, and a function that edits returns a new `d` written absolute.

const EPS = 1e-6;
const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const pointAt = (args, i) => ({ x: args[i], y: args[i + 1] });
const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) < EPS;
const endIndex = ({ command, args }) => (command === "A" ? 5 : args.length - 2);
const endOf = (edge) => pointAt(edge.args, endIndex(edge));
const controlSlots = ({ command }) => (command === "C" ? [0, 2] : command === "Q" ? [0] : []);

// Each segment with the point it starts from: [{ segment, command, args, from, start }] (start is the
// subpath's first point, where a Z returns to).
function walk(segments) {
	const out = [];
	let at = { x: 0, y: 0 };
	let start = at;
	segments.forEach((segment, i) => {
		out.push({ segment: i, command: segment.command, args: segment.args, from: at, start });
		if (segment.command === "Z") at = start;
		else {
			at = pointAt(segment.args, endIndex(segment));
			if (segment.command === "M") start = at;
		}
	});
	return out;
}

// An elliptical arc from `from` in centre form, or null when it is degenerate (a straight line).
function arcCentre(from, [rx, ry, rotation, large, sweep, x, y]) {
	rx = Math.abs(rx);
	ry = Math.abs(ry);
	if (!rx || !ry || (from.x === x && from.y === y)) return null;
	const phi = (rotation * Math.PI) / 180;
	const [cos, sin] = [Math.cos(phi), Math.sin(phi)];
	const dx = (from.x - x) / 2;
	const dy = (from.y - y) / 2;
	const x1 = cos * dx + sin * dy;
	const y1 = -sin * dx + cos * dy;
	const lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
	if (lambda > 1) {
		rx *= Math.sqrt(lambda);
		ry *= Math.sqrt(lambda);
	}
	const den = rx * rx * y1 * y1 + ry * ry * x1 * x1;
	const coef = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - den) / den));
	const cxp = (coef * rx * y1) / ry;
	const cyp = (-coef * ry * x1) / rx;
	const cx = cos * cxp - sin * cyp + (from.x + x) / 2;
	const cy = sin * cxp + cos * cyp + (from.y + y) / 2;
	const theta = Math.atan2((y1 - cyp) / ry, (x1 - cxp) / rx);
	let delta = Math.atan2((-y1 - cyp) / ry, (-x1 - cxp) / rx) - theta;
	if (sweep && delta < 0) delta += 2 * Math.PI;
	if (!sweep && delta > 0) delta -= 2 * Math.PI;
	return { cx, cy, rx, ry, phi, theta, delta };
}
const arcAt = ({ cx, cy, rx, ry, phi, theta, delta }, t) => {
	const a = theta + delta * t;
	return { x: cx + rx * Math.cos(phi) * Math.cos(a) - ry * Math.sin(phi) * Math.sin(a), y: cy + rx * Math.sin(phi) * Math.cos(a) + ry * Math.cos(phi) * Math.sin(a) };
};

// The point at t (0..1) along one drawable segment starting at `from`.
function evaluate({ command, args, from, start }, t) {
	if (command === "Z") return lerp(from, start, t);
	if (command === "L") return lerp(from, pointAt(args, 0), t);
	if (command === "Q") {
		const q = pointAt(args, 0);
		return lerp(lerp(from, q, t), lerp(q, pointAt(args, 2), t), t);
	}
	if (command === "C") {
		const [c1, c2, p1] = [pointAt(args, 0), pointAt(args, 2), pointAt(args, 4)];
		const [a, b, c] = [lerp(from, c1, t), lerp(c1, c2, t), lerp(c2, p1, t)];
		return lerp(lerp(a, b, t), lerp(b, c, t), t);
	}
	const centre = arcCentre(from, args);
	return centre ? arcAt(centre, t) : lerp(from, pointAt(args, 5), t);
}

// The anchors, in path order: each `{ segment, index, x, y }` plus `subpath` (which M it follows),
// `first` and `last` (the ends of its subpath), `closed` (it ends with Z) and `smooth`.
export function pathAnchors(d) {
	const anchors = [];
	toSubpaths(absoluteSegments(d)).forEach((sp, subpath) => {
		const count = anchorCount(sp);
		const ends = ends_(sp);
		for (let k = 0; k < count; k++) {
			const ref = k === 0 ? { segment: sp.startSeg, index: 0 } : { segment: sp.edges[k - 1].seg, index: endIndex(sp.edges[k - 1]) };
			anchors.push({ ...ref, x: ends[k].x, y: ends[k].y, subpath, first: k === 0, last: k === count - 1, closed: sp.closed, smooth: isSmooth(sp, k) });
		}
	});
	return anchors;
}

// The point on the path nearest `point`, over every drawable segment (a Z counts as its closing
// line): `{ segment, t, x, y, distance }`, or null for a path with nothing to draw. Curves are
// sampled `steps` times per segment, then narrowed in on the closest stretch.
export function nearestOnPath(d, point, { steps = 24 } = {}) {
	let best = null;
	for (const s of walk(absoluteSegments(d))) {
		if (s.command === "M") continue;
		const target = s.command === "Z" ? s.start : pointAt(s.args, endIndex(s));
		if (s.command !== "A" && near(s.from, target) && s.command !== "C" && s.command !== "Q") continue;
		const distance = (t) => {
			const p = evaluate(s, t);
			return Math.hypot(p.x - point.x, p.y - point.y);
		};
		let t;
		if (s.command === "L" || s.command === "Z") {
			const [dx, dy] = [target.x - s.from.x, target.y - s.from.y];
			t = Math.min(1, Math.max(0, ((point.x - s.from.x) * dx + (point.y - s.from.y) * dy) / (dx * dx + dy * dy)));
		} else {
			const n = Math.max(2, steps);
			let at = 0;
			for (let i = 1; i <= n; i++) if (distance(i / n) < distance(at / n)) at = i;
			let [lo, hi] = [Math.max(0, (at - 1) / n), Math.min(1, (at + 1) / n)];
			for (let i = 0; i < 30; i++) {
				const [a, b] = [lo + (hi - lo) / 3, hi - (hi - lo) / 3];
				if (distance(a) < distance(b)) hi = b;
				else lo = a;
			}
			t = (lo + hi) / 2;
		}
		const p = evaluate(s, t);
		const dist = distance(t);
		if (!best || dist < best.distance) best = { segment: s.segment, t, x: p.x, y: p.y, distance: dist };
	}
	return best;
}

// d with a new anchor on `segment` at t (0..1), the shape unchanged. A line splits in two; a curve
// by de Casteljau; an arc into two arcs of its own ellipse; the line a Z closes with gets an L
// inserted before the Z.
export function splitPathAt(d, segment, t) {
	const segments = absoluteSegments(d).map(({ command, args }) => ({ command, args: [...args] }));
	const s = walk(segments)[segment];
	if (!s || s.command === "M") return formatSegments(segments);
	const mid = evaluate(s, t);
	let parts;
	if (s.command === "Z") parts = [{ command: "L", args: [mid.x, mid.y] }, { command: "Z", args: [] }];
	else if (s.command === "L") parts = [{ command: "L", args: [mid.x, mid.y] }, { command: "L", args: [...s.args] }];
	else if (s.command === "Q") {
		const [q, p1] = [pointAt(s.args, 0), pointAt(s.args, 2)];
		const [a, b] = [lerp(s.from, q, t), lerp(q, p1, t)];
		parts = [{ command: "Q", args: [a.x, a.y, mid.x, mid.y] }, { command: "Q", args: [b.x, b.y, p1.x, p1.y] }];
	} else if (s.command === "C") {
		const [c1, c2, p1] = [pointAt(s.args, 0), pointAt(s.args, 2), pointAt(s.args, 4)];
		const [a, b, c] = [lerp(s.from, c1, t), lerp(c1, c2, t), lerp(c2, p1, t)];
		const [ab, bc] = [lerp(a, b, t), lerp(b, c, t)];
		parts = [{ command: "C", args: [a.x, a.y, ab.x, ab.y, mid.x, mid.y] }, { command: "C", args: [bc.x, bc.y, c.x, c.y, p1.x, p1.y] }];
	} else {
		const centre = arcCentre(s.from, s.args);
		if (!centre) parts = [{ command: "L", args: [mid.x, mid.y] }, { command: "L", args: s.args.slice(5) }];
		else {
			const [, , rotation, , sweep, x, y] = s.args;
			const { rx, ry, delta } = centre;
			parts = [
				{ command: "A", args: [rx, ry, rotation, Math.abs(delta * t) > Math.PI ? 1 : 0, sweep, mid.x, mid.y] },
				{ command: "A", args: [rx, ry, rotation, Math.abs(delta * (1 - t)) > Math.PI ? 1 : 0, sweep, x, y] },
			];
		}
	}
	segments.splice(segment, 1, ...parts);
	return formatSegments(segments);
}

// d with these anchors removed. The segment after a removed anchor keeps its own end and drops the
// control point that was the anchor's, so neighbours join; a removed start passes the M on to the
// next anchor. A subpath left with fewer than two anchors goes entirely.
export function removePathPoints(d, anchors) {
	const sps = toSubpaths(absoluteSegments(d));
	const doomed = new Map();
	for (const ref of anchors) {
		const found = locateAnchor(sps, ref);
		if (found) doomed.set(found.sp, [...(doomed.get(found.sp) ?? []), found.k]);
	}
	for (const [sp, ks] of doomed) for (const k of [...new Set(ks)].sort((a, b) => b - a)) removeAnchor(sp, k);
	return fromSubpaths(sps.filter((sp) => !doomed.has(sp) || anchorCount(sp) >= 2));
}

// d with many points moved together. An anchor takes its attached control points along (as
// `movePathPoint` does) and nothing is moved twice, so an anchor and its own control can both be named.
export function movePathPoints(d, points, dx, dy) {
	const sps = toSubpaths(absoluteSegments(d));
	const moved = new Set();
	const shift = (si, e, args, i) => {
		const key = `${si}:${e}:${i}`;
		if (moved.has(key)) return;
		moved.add(key);
		args[i] += dx;
		args[i + 1] += dy;
	};
	const shiftEdge = (si, sp, e, i) => sp.edges[e] && shift(si, e, sp.edges[e].args, i);
	for (const ref of points) {
		const anchor = locateAnchor(sps, ref);
		if (anchor) {
			const { sp, k } = anchor;
			const si = sps.indexOf(sp);
			const pe = prevEdge(sp, k);
			const ne = nextEdge(sp, k);
			if (k === 0) {
				const start = [sp.start.x, sp.start.y];
				const key = `${si}:s`;
				if (!moved.has(key)) {
					moved.add(key);
					sp.start = { x: start[0] + dx, y: start[1] + dy };
				}
			}
			if (pe >= 0) {
				const edge = sp.edges[pe];
				if (k !== 0 || sp.wrap) shiftEdge(si, sp, pe, endIndex(edge));
				if (edge.command === "C") shiftEdge(si, sp, pe, 2);
			}
			if (ne >= 0 && sp.edges[ne].command === "C") shiftEdge(si, sp, ne, 0);
			continue;
		}
		const control = locateControl(sps, ref);
		if (control) shiftEdge(sps.indexOf(control.sp), control.sp, control.e, control.i);
	}
	return fromSubpaths(sps);
}

// d with one control point moved. With `mirror` and a smooth anchor, the anchor's other control
// turns to stay in line (keeping its own length).
export function moveControl(d, point, dx, dy, { mirror = false } = {}) {
	const sps = toSubpaths(absoluteSegments(d));
	const found = locateControl(sps, point);
	if (!found) return formatSegments(absoluteSegments(d));
	const { sp, e, i } = found;
	const edge = sp.edges[e];
	let opposite = null;
	if (mirror && edge.command === "C") {
		const k = i === 0 ? e : endAnchorOf(sp, e);
		if (isSmooth(sp, k)) opposite = i === 0 ? { edge: sp.edges[prevEdge(sp, k)], at: 2 } : { edge: sp.edges[nextEdge(sp, k)], at: 0 };
		if (opposite) {
			const anchor = anchorPoints(sp)[k];
			const length = Math.hypot(opposite.edge.args[opposite.at] - anchor.x, opposite.edge.args[opposite.at + 1] - anchor.y);
			edge.args[i] += dx;
			edge.args[i + 1] += dy;
			const [vx, vy] = [anchor.x - edge.args[i], anchor.y - edge.args[i + 1]];
			const size = Math.hypot(vx, vy);
			if (size > EPS) {
				opposite.edge.args[opposite.at] = anchor.x + (vx / size) * length;
				opposite.edge.args[opposite.at + 1] = anchor.y + (vy / size) * length;
			}
			return fromSubpaths(sps);
		}
	}
	edge.args[i] += dx;
	edge.args[i + 1] += dy;
	return fromSubpaths(sps);
}

// d with the anchor turned from corner to smooth, or back. Smooth: its in and out control points
// lie along the line between its neighbours, a third of the way to each (adjacent L and Q become C;
// an end of an open subpath has only one side, so it stays a corner). Corner: both control points
// fall onto the anchor, and an adjacent C left with both controls on its ends turns back into an L.
export function toggleSmooth(d, anchor) {
	const sps = toSubpaths(absoluteSegments(d));
	const found = locateAnchor(sps, anchor);
	if (!found) return formatSegments(absoluteSegments(d));
	const { sp, k } = found;
	const smooth = isSmooth(sp, k);
	if (!smooth && sp.closed && !sp.wrap && (k === 0 || k === sp.edges.length)) closeExplicitly(sp);
	const pe = prevEdge(sp, k);
	const ne = nextEdge(sp, k);
	if (!smooth && (pe < 0 || ne < 0)) return fromSubpaths(sps);
	const pts = anchorPoints(sp);
	const here = pts[k];
	for (const e of [pe, ne]) if (e >= 0) toCubic(sp.edges[e], pts[e]);
	if (smooth) {
		if (pe >= 0 && sp.edges[pe].command === "C") [sp.edges[pe].args[2], sp.edges[pe].args[3]] = [here.x, here.y];
		if (ne >= 0 && sp.edges[ne].command === "C") [sp.edges[ne].args[0], sp.edges[ne].args[1]] = [here.x, here.y];
	} else if (pe >= 0 && ne >= 0) {
		const [before, after] = [pts[pe], pts[ne + 1]];
		const length = Math.hypot(after.x - before.x, after.y - before.y);
		if (length < EPS) return fromSubpaths(sps);
		const [ux, uy] = [(after.x - before.x) / length, (after.y - before.y) / length];
		const [lin, lout] = [Math.hypot(here.x - before.x, here.y - before.y) / 3, Math.hypot(after.x - here.x, after.y - here.y) / 3];
		if (sp.edges[pe].command === "C") [sp.edges[pe].args[2], sp.edges[pe].args[3]] = [here.x - ux * lin, here.y - uy * lin];
		if (sp.edges[ne].command === "C") [sp.edges[ne].args[0], sp.edges[ne].args[1]] = [here.x + ux * lout, here.y + uy * lout];
	}
	for (const e of [pe, ne]) if (e >= 0) straighten(sp.edges[e], pts[e]);
	return fromSubpaths(sps);
}

// d with the anchor's subpath closed by a Z (as it is already, if it is).
export function closeSubpath(d, anchor) {
	const sps = toSubpaths(absoluteSegments(d));
	const found = locateAnchor(sps, anchor);
	if (found) found.sp.closed = true;
	return fromSubpaths(sps);
}

// d with the anchor's closed subpath opened between `anchor` and the one after it: the subpath now
// starts at that next anchor and ends at `anchor`, its old closing segment drawn out in full.
export function openSubpath(d, anchor) {
	const sps = toSubpaths(absoluteSegments(d));
	const found = locateAnchor(sps, anchor);
	if (!found || !found.sp.closed) return fromSubpaths(sps);
	const { sp, k } = found;
	closeExplicitly(sp);
	const count = sp.edges.length;
	const pts = anchorPoints(sp);
	const first = (k + 1) % count;
	sp.start = pts[first];
	sp.edges = Array.from({ length: count - 1 }, (_, n) => sp.edges[(first + n) % count]);
	sp.closed = false;
	sp.wrap = false;
	sp.startSeg = -1;
	return fromSubpaths(sps);
}

// The pen. With `from` (an end anchor of an open subpath), d gains a new anchor at (x, y) after that
// end; if `from` is the subpath's first anchor the subpath is reversed first. `control` makes the new
// segment a curve whose second control point mirrors `control` about the new anchor (the point a drag
// pulled out); its first control is `startControl` if given, else the old end itself. Without `from`
// a new subpath `M x y` starts at the end of d.
export function appendToPath(d, { x, y }, { from, control, startControl } = {}) {
	const sps = toSubpaths(absoluteSegments(d));
	const found = from && locateAnchor(sps, from);
	if (!found) {
		if (from) return fromSubpaths(sps);
		sps.push({ start: { x, y }, startSeg: -1, edges: [], closed: false, zSeg: -1, wrap: false });
		return fromSubpaths(sps);
	}
	const { sp, k } = found;
	if (sp.closed) return fromSubpaths(sps);
	if (k !== anchorCount(sp) - 1) {
		if (k !== 0) return fromSubpaths(sps);
		reverse(sp);
	}
	const end = anchorPoints(sp).at(-1);
	const args = control
		? { command: "C", args: [startControl?.x ?? end.x, startControl?.y ?? end.y, 2 * x - control.x, 2 * y - control.y, x, y] }
		: { command: "L", args: [x, y] };
	sp.edges.push({ seg: -2, ...args });
	return fromSubpaths(sps);
}

// ── subpath model ──
function toSubpaths(segments) {
	const sps = [];
	let current = null;
	let at = { x: 0, y: 0 };
	segments.forEach(({ command, args }, i) => {
		if (command === "M") {
			at = pointAt(args, 0);
			current = { start: at, startSeg: i, edges: [], closed: false, zSeg: -1, wrap: false };
			sps.push(current);
		} else if (command === "Z") {
			if (current) {
				current.closed = true;
				current.zSeg = i;
				at = current.start;
			}
			current = null;
		} else {
			if (!current) {
				current = { start: at, startSeg: -1, edges: [], closed: false, zSeg: -1, wrap: false };
				sps.push(current);
			}
			const edge = { seg: i, command, args: [...args] };
			current.edges.push(edge);
			at = endOf(edge);
		}
	});
	for (const sp of sps) sp.wrap = sp.closed && sp.edges.length > 0 && near(endOf(sp.edges.at(-1)), sp.start);
	return sps;
}

function fromSubpaths(sps) {
	const segments = [];
	for (const sp of sps) {
		segments.push({ command: "M", args: [sp.start.x, sp.start.y] });
		for (const { command, args } of sp.edges) segments.push({ command, args });
		if (sp.closed) segments.push({ command: "Z", args: [] });
	}
	return formatSegments(segments);
}

const anchorCount = (sp) => sp.edges.length + (sp.wrap ? 0 : 1);
const endAnchorOf = (sp, e) => (sp.wrap && e === sp.edges.length - 1 ? 0 : e + 1);
const anchorPoints = (sp) => [sp.start, ...sp.edges.map(endOf)];
const ends_ = (sp) => anchorPoints(sp).slice(0, anchorCount(sp));
const prevEdge = (sp, k) => (k > 0 ? k - 1 : sp.wrap ? sp.edges.length - 1 : -1);
const nextEdge = (sp, k) => (k < sp.edges.length ? k : -1);

function locateAnchor(sps, { segment, index }) {
	for (const sp of sps) {
		if (sp.startSeg === segment && index === 0 && segment >= 0) return { sp, k: 0 };
		for (let e = 0; e < sp.edges.length; e++) if (sp.edges[e].seg === segment && endIndex(sp.edges[e]) === index) return { sp, k: endAnchorOf(sp, e) };
	}
	return null;
}
function locateControl(sps, { segment, index }) {
	for (const sp of sps)
		for (let e = 0; e < sp.edges.length; e++) if (sp.edges[e].seg === segment && controlSlots(sp.edges[e]).includes(index)) return { sp, e, i: index };
	return null;
}

// The control points an anchor has (null where there is none, or it sits on the anchor).
function controlsOf(sp, k) {
	const here = anchorPoints(sp)[k];
	const pick = (edge, i) => {
		if (!edge || !controlSlots(edge).includes(i)) return null;
		const p = pointAt(edge.args, i);
		return near(p, here) ? null : p;
	};
	const [pe, ne] = [prevEdge(sp, k), nextEdge(sp, k)];
	const before = sp.edges[pe];
	return { here, into: pick(before, before?.command === "C" ? 2 : 0), out: pick(sp.edges[ne], 0) };
}
function isSmooth(sp, k) {
	const { here, into, out } = controlsOf(sp, k);
	if (!into || !out) return false;
	const [ax, ay, bx, by] = [into.x - here.x, into.y - here.y, out.x - here.x, out.y - here.y];
	const [la, lb] = [Math.hypot(ax, ay), Math.hypot(bx, by)];
	return Math.abs(ax * by - ay * bx) <= 1e-3 * la * lb && ax * bx + ay * by < 0;
}

function toCubic(edge, from) {
	const to = endOf(edge);
	if (edge.command === "L") Object.assign(edge, { command: "C", args: [from.x, from.y, to.x, to.y, to.x, to.y] });
	else if (edge.command === "Q") {
		const q = pointAt(edge.args, 0);
		const [a, b] = [lerp(from, q, 2 / 3), lerp(to, q, 2 / 3)];
		Object.assign(edge, { command: "C", args: [a.x, a.y, b.x, b.y, to.x, to.y] });
	}
}
function straighten(edge, from) {
	if (edge.command === "C" && near(pointAt(edge.args, 0), from) && near(pointAt(edge.args, 2), endOf(edge))) Object.assign(edge, { command: "L", args: edge.args.slice(4) });
}
// A closed subpath's implicit closing line, drawn as an edge back to the start.
function closeExplicitly(sp) {
	if (sp.wrap) return;
	sp.edges.push({ seg: -2, command: "L", args: [sp.start.x, sp.start.y] });
	sp.wrap = true;
}

function removeAnchor(sp, k) {
	const pts = anchorPoints(sp);
	const count = anchorCount(sp);
	if (k === 0) {
		if (!sp.edges.length) return;
		sp.start = pts[1];
		sp.startSeg = -1;
		sp.edges.shift();
		if (sp.wrap) {
			const last = sp.edges.at(-1);
			if (last) {
				last.args[endIndex(last)] = sp.start.x;
				last.args[endIndex(last) + 1] = sp.start.y;
				if (last.command === "C") [last.args[2], last.args[3]] = [sp.start.x, sp.start.y];
			}
		}
		return;
	}
	if (k === count - 1 && !sp.wrap) {
		sp.edges.pop();
		return;
	}
	sp.edges.splice(k - 1, 1);
	const next = sp.edges[k - 1];
	if (next?.command === "C") [next.args[0], next.args[1]] = [pts[k - 1].x, pts[k - 1].y];
}

function reverse(sp) {
	const pts = anchorPoints(sp);
	const edges = sp.edges.map((edge, e) => {
		const back = pts[e];
		const { command, args } = edge;
		if (command === "C") return { seg: -2, command, args: [args[2], args[3], args[0], args[1], back.x, back.y] };
		if (command === "A") return { seg: -2, command, args: [args[0], args[1], args[2], args[3], 1 - args[4], back.x, back.y] };
		return { seg: -2, command, args: [...args.slice(0, -2), back.x, back.y] };
	});
	sp.start = pts.at(-1);
	sp.startSeg = -1;
	sp.edges = edges.reverse();
}
