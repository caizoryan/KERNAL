// How an edge runs from an output port to an input port, in the four shapes the Board offers: "curve" (a cubic S-curve),
// "orthogonal" (right-angled runs with rounded corners), "lanes" (orthogonal, each edge's turns moved by a hash of its id so
// parallel edges run apart) and "angled" (lanes on 45° diagonals). Geometry carried over from v1's core/ties.js, without
// Ties: a route is always port to port, leaving east and arriving from the west. Pure; used by app/board/wires.js.

export const SHAPES = ["curve", "orthogonal", "lanes", "angled"];

const STUB = 24; // how far an edge runs straight out of a port before it may turn
const CORNER = 16;
const LANE = 6; // a lane is this far from the next; an edge's lane is up to 3 lanes either side
const CHAMFER = 12;
const ROUNDING = { orthogonal: CORNER, lanes: CORNER, angled: 10 };
const NO_SPREAD = { shift: 0, outStub: STUB, inStub: STUB };

// FNV-1a, 32 bits.
function hash(text) {
	let h = 0x811c9dc5;
	for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
	return h;
}

// How far the edge's middle run moves off the midpoint, and how far it runs out of and into its ends before turning.
function spreadOf(id) {
	if (id == null) return NO_SPREAD;
	return { shift: ((hash(id) % 7) - 3) * LANE, outStub: STUB + (hash(`${id}>`) % 4) * LANE, inStub: STUB + (hash(`${id}<`) % 4) * LANE };
}

const dedupe = (points) => points.filter((p, i) => !i || p.x !== points[i - 1].x || p.y !== points[i - 1].y);

// The corners of the right-angled run from `a` to `b`, ends included. `spread` moves the middle run (and the loop of an edge
// that doubles back) and sets how long each end runs straight.
function elbows(a, b, spread) {
	const { shift, outStub, inStub } = spread;
	const p = { x: a.x + outStub, y: a.y };
	const q = { x: b.x - inStub, y: b.y };
	if (q.x >= p.x) {
		const lane = (p.x + q.x) / 2 + shift;
		return dedupe([a, p, { x: lane, y: p.y }, { x: lane, y: q.y }, q, b]);
	}
	// Facing away: loop above both ends instead of cutting back through them.
	const lane = Math.min(a.y, b.y) - STUB * 2 + shift;
	return dedupe([a, p, { x: p.x, y: lane }, { x: q.x, y: lane }, q, b]);
}

// As `elbows`, but height changes on 45° diagonals: a diagonal centred on the edge's lane, a vertical run between two when the
// gap is too narrow for one, and chamfered corners on a loop.
function angles(a, b, spread) {
	const { shift, outStub, inStub } = spread;
	const p = a.x + outStub;
	const q = b.x - inStub;
	const dy = b.y - a.y;
	const sign = Math.sign(dy);
	let middle;
	if (q >= p) {
		const run = Math.min(Math.abs(dy) / 2, (q - p) / 2);
		const lane = Math.max(p + run, Math.min(q - run, (p + q) / 2 + shift));
		middle = [[lane - run, a.y], [lane, a.y + sign * run], [lane, b.y - sign * run], [lane + run, b.y]];
	} else {
		const lane = Math.min(a.y, b.y) - STUB * 2 + shift;
		const up = Math.sign(lane - a.y) || -1;
		middle = [[p - CHAMFER, a.y], [p, a.y + up * CHAMFER], [p, lane - up * CHAMFER], [p - CHAMFER, lane], [q + CHAMFER, lane], [q, lane - up * CHAMFER], [q, b.y + up * CHAMFER], [q + CHAMFER, b.y]];
	}
	return dedupe([[a.x, a.y], ...middle, [b.x, b.y]].map(([x, y]) => ({ x, y })));
}

// Straight runs between the corners, each corner rounded by up to `corner` (half the shorter run at most).
function roundedPath(points, corner) {
	let d = `M ${points[0].x} ${points[0].y}`;
	for (let i = 1; i < points.length - 1; i++) {
		const [a, b, c] = [points[i - 1], points[i], points[i + 1]];
		const before = Math.hypot(b.x - a.x, b.y - a.y);
		const after = Math.hypot(c.x - b.x, c.y - b.y);
		const r = Math.min(corner, before / 2, after / 2);
		d += ` L ${b.x + ((a.x - b.x) * r) / before} ${b.y + ((a.y - b.y) * r) / before} Q ${b.x} ${b.y} ${b.x + ((c.x - b.x) * r) / after} ${b.y + ((c.y - b.y) * r) / after}`;
	}
	const last = points.at(-1);
	return `${d} L ${last.x} ${last.y}`;
}

// Samples a polyline by arc-length `fraction` (0..1), returning `{ x, y }`.
function pointOnPolyline(points, fraction) {
	if (!points.length) return { x: 0, y: 0 };
	if (points.length === 1 || fraction <= 0) return { x: points[0].x, y: points[0].y };
	const lengths = [0];
	let total = 0;
	for (let i = 1; i < points.length; i++) {
		total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
		lengths.push(total);
	}
	if (!total || fraction >= 1) return { x: points.at(-1).x, y: points.at(-1).y };
	const target = total * fraction;
	for (let i = 1; i < lengths.length; i++) {
		if (lengths[i] < target) continue;
		const span = lengths[i] - lengths[i - 1] || 1;
		const t = (target - lengths[i - 1]) / span;
		return { x: points[i - 1].x + (points[i].x - points[i - 1].x) * t, y: points[i - 1].y + (points[i].y - points[i - 1].y) * t };
	}
	return { x: points.at(-1).x, y: points.at(-1).y };
}

function pointOnCubic(p0, p1, p2, p3, fraction) {
	const samples = [];
	for (let i = 0; i <= 16; i++) {
		const t = i / 16;
		const u = 1 - t;
		samples.push({
			x: u ** 3 * p0.x + 3 * u ** 2 * t * p1.x + 3 * u * t ** 2 * p2.x + t ** 3 * p3.x,
			y: u ** 3 * p0.y + 3 * u ** 2 * t * p1.y + 3 * u * t ** 2 * p2.y + t ** 3 * p3.y,
		});
	}
	return pointOnPolyline(samples, fraction);
}

// Both the SVG `d` path and analytical point lookup along the edge, avoiding browser DOM layout reads.
export function edgeGeometry(from, to, shape = "curve", id) {
	if (shape === "curve") {
		const bend = Math.max(40, Math.abs(to.x - from.x) / 2);
		const c1 = { x: from.x + bend, y: from.y };
		const c2 = { x: to.x - bend, y: to.y };
		return {
			d: `M ${from.x} ${from.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${to.x} ${to.y}`,
			at: (fraction) => pointOnCubic(from, c1, c2, to, fraction),
		};
	}
	const spread = shape === "orthogonal" ? NO_SPREAD : spreadOf(id);
	const points = shape === "angled" ? angles(from, to, spread) : elbows(from, to, spread);
	return {
		d: roundedPath(points, ROUNDING[shape]),
		at: (fraction) => pointOnPolyline(points, fraction),
	};
}

// The SVG path of the edge `id` from output point `from` to input point `to` in `shape`. "lanes" and "angled" spread the edge
// by its id; without one they draw as if every offset were zero.
export const edgePath = (from, to, shape = "curve", id) => edgeGeometry(from, to, shape, id).d;
