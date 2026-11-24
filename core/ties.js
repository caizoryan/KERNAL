// Edge routes. DOM-free: board.js draws and hit-tests with these.
//
// A route is the points an edge is drawn through: its output port, any ties in between, then its
// input port. A port is a bare `{ x, y }` (the edge leaves/arrives horizontally); a tie slot carries
// `dir`, the unit vector the bundle runs along there. Each stretch between neighbours is drawn in one
// of four shapes: "curve", a cubic Bézier; "orthogonal", right-angled runs with rounded corners
// (canvas-pi's edges); "lanes", orthogonal with each edge's turns moved by a hash of its id, so
// edges between the same columns run side by side instead of on top of each other; and "angled",
// "lanes" again but changing height on 45° diagonals. The shape only changes how a route is drawn
// and hit, never the route itself. "lanes" and "angled" take the edge's id; without one they draw
// as if every offset were zero.

// The control points of the cubic from `a` to `b`.
function stretch(a, b) {
	const chord = Math.hypot(b.x - a.x, b.y - a.y);
	// Port to port is today's S-curve: bend by half the horizontal gap, at least 40.
	if (!a.dir && !b.dir) {
		const bend = Math.max(40, Math.abs(b.x - a.x) / 2);
		return [{ x: a.x + bend, y: a.y }, { x: b.x - bend, y: b.y }];
	}
	const lead = a.dir ? chord / 3 : Math.max(40, chord / 2);
	const trail = b.dir ? chord / 3 : Math.max(40, chord / 2);
	return [
		a.dir ? { x: a.x + a.dir.x * lead, y: a.y + a.dir.y * lead } : { x: a.x + lead, y: a.y },
		b.dir ? { x: b.x - b.dir.x * trail, y: b.y - b.dir.y * trail } : { x: b.x - trail, y: b.y },
	];
}

// ---- orthogonal: the elbow router from canvas-pi (browser/edges.js), on `{ x, y }` points
const STUB = 24; // how far an edge runs straight out of a port or tie before it may turn
const CORNER = 16;

// A direction snapped to the nearest axis, as [x, y]. A port's is east (+x).
const axisOf = (dir) => (!dir ? [1, 0] : Math.abs(dir.x) >= Math.abs(dir.y) ? [Math.sign(dir.x) || 1, 0] : [0, Math.sign(dir.y)]);

// ---- lanes and angled: an edge's own offsets, from a hash of its id
const LANE = 6; // a lane is this far from the next, and an edge's lane is up to 3 lanes either side
const NO_SPREAD = { shift: 0, outStub: STUB, inStub: STUB };

// FNV-1a, 32 bits.
function hash(text) {
	let h = 0x811c9dc5;
	for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
	return h;
}

// How far the edge's middle run moves off the midpoint, and how far it runs out of and into its ends
// before it turns: the same for every stretch of the edge.
function spreadOf(id) {
	if (id == null) return NO_SPREAD;
	return {
		shift: ((hash(id) % 7) - 3) * LANE,
		outStub: STUB + (hash(`${id}>`) % 4) * LANE,
		inStub: STUB + (hash(`${id}<`) % 4) * LANE,
	};
}

// The corners of the right-angled run from `a` to `b`, ends included: out of `a` along its direction,
// into `b` along its own. `u` and `v` point out of each end, as canvas-pi's sides do. `spread` moves
// the middle run (and the loop of an edge that doubles back) and sets how long each end runs straight.
function elbows(a, b, spread = NO_SPREAD) {
	const { shift, outStub, inStub } = spread;
	const u = axisOf(a.dir);
	const v = axisOf(b.dir).map((n) => -n);
	const start = [a.x, a.y], end = [b.x, b.y];
	const horizontal = u[0] !== 0, targetHorizontal = v[0] !== 0;
	const axis = horizontal ? 0 : 1, cross = 1 - axis;
	const p = start.map((n, i) => n + u[i] * outStub);
	const q = end.map((n, i) => n + v[i] * inStub);
	let middle;
	if (horizontal === targetHorizontal) {
		if (u[axis] !== v[axis] && (q[axis] - p[axis]) * u[axis] < 0) {
			// Facing away: loop outside the endpoints instead of cutting back through them.
			const lane = Math.min(start[cross], end[cross]) - STUB * 2 + shift;
			const c = [...p], d = [...q];
			c[cross] = d[cross] = lane;
			middle = [c, d];
		} else {
			const lane = (u[axis] === v[axis] ? (u[axis] > 0 ? Math.max(p[axis], q[axis]) : Math.min(p[axis], q[axis])) : (p[axis] + q[axis]) / 2) + shift;
			const c = [...p], d = [...q];
			c[axis] = d[axis] = lane;
			middle = [c, d];
		}
	} else {
		middle = [horizontal ? [q[0], p[1]] : [p[0], q[1]]];
	}
	return dedupe([start, p, ...middle, q, end].map(([x, y]) => ({ x, y })));
}

const dedupe = (points) => points.filter((p, i) => !i || p.x !== points[i - 1].x || p.y !== points[i - 1].y);

// The corners of an "angled" stretch: as `elbows`, but height changes on 45° diagonals. Out of `a`
// and into `b` horizontally, a diagonal centred on the edge's lane, with a vertical run between two
// diagonals when the gap is too narrow for one. An edge that doubles back loops above both ends with
// 45° chamfers. Only for stretches whose ends both run east (ports, and ties across a level bundle);
// any other stretch is drawn as `elbows`.
const CHAMFER = 12;
function angles(a, b, spread = NO_SPREAD) {
	const east = (dir) => axisOf(dir)[0] === 1;
	if (!east(a.dir) || !east(b.dir)) return elbows(a, b, spread);
	const { shift, outStub, inStub } = spread;
	const p = a.x + outStub, q = b.x - inStub;
	const dy = b.y - a.y, sign = Math.sign(dy);
	let middle;
	if (q >= p) {
		// `run` each side of the lane: half the height when one diagonal fits, else what room there is.
		const run = Math.min(Math.abs(dy) / 2, (q - p) / 2);
		const lane = Math.max(p + run, Math.min(q - run, (p + q) / 2 + shift));
		middle = [[lane - run, a.y], [lane, a.y + sign * run], [lane, b.y - sign * run], [lane + run, b.y]];
	} else {
		const lane = Math.min(a.y, b.y) - STUB * 2 + shift, up = Math.sign(lane - a.y) || -1, c = CHAMFER;
		middle = [[p - c, a.y], [p, a.y + up * c], [p, lane - up * c], [p - c, lane], [q + c, lane], [q, lane - up * c], [q, b.y + up * c], [q + c, b.y]];
	}
	return dedupe([[a.x, a.y], ...middle, [b.x, b.y]].map(([x, y]) => ({ x, y })));
}

// The corners of one stretch in a cornered shape, and how far each corner is rounded.
const cornersOf = { orthogonal: (a, b) => elbows(a, b), lanes: elbows, angled: angles };
const ROUNDING = { orthogonal: CORNER, lanes: CORNER, angled: 10 };

// The whole route's corners, stretch after stretch.
const routeCorners = (route, shape, spread) => dedupe(route.slice(1).flatMap((b, i) => cornersOf[shape](route[i], b, spread)));

// Straight runs between the corners, each corner rounded by up to `corner` (half the shorter run at most).
function roundedPath(points, corner = CORNER) {
	let d = `M ${points[0].x} ${points[0].y}`;
	for (let i = 1; i < points.length - 1; i++) {
		const [a, b, c] = [points[i - 1], points[i], points[i + 1]];
		const before = Math.hypot(b.x - a.x, b.y - a.y);
		const after = Math.hypot(c.x - b.x, c.y - b.y);
		const r = Math.min(corner, before / 2, after / 2);
		const entry = { x: b.x + ((a.x - b.x) * r) / before, y: b.y + ((a.y - b.y) * r) / before };
		const exit = { x: b.x + ((c.x - b.x) * r) / after, y: b.y + ((c.y - b.y) * r) / after };
		d += ` L ${entry.x} ${entry.y} Q ${b.x} ${b.y} ${exit.x} ${exit.y}`;
	}
	const last = points.at(-1);
	return `${d} L ${last.x} ${last.y}`;
}

// The point a fraction `s` of the way along a polyline, by length.
function along(points, s) {
	const lengths = points.slice(1).map((p, i) => Math.hypot(p.x - points[i].x, p.y - points[i].y));
	let left = s * lengths.reduce((sum, n) => sum + n, 0);
	for (let i = 0; i < lengths.length; i++) {
		if (left <= lengths[i] || i === lengths.length - 1) {
			const f = lengths[i] ? Math.min(1, left / lengths[i]) : 0;
			const [a, b] = [points[i], points[i + 1]];
			return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
		}
		left -= lengths[i];
	}
	return { x: points[0].x, y: points[0].y };
}

// The SVG path of a route: `M … C … C …`, or for the cornered shapes `M … L … Q …`. `id` is the
// edge's, which "lanes" and "angled" spread it by.
export function routePath(route, shape = "curve", id) {
	if (shape in cornersOf) return roundedPath(routeCorners(route, shape, spreadOf(id)), ROUNDING[shape]);
	let d = `M ${route[0].x} ${route[0].y}`;
	for (let i = 1; i < route.length; i++) {
		const [c1, c2] = stretch(route[i - 1], route[i]);
		d += ` C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${route[i].x} ${route[i].y}`;
	}
	return d;
}

// The point a fraction `t` of the way along the route, by parameter: each stretch takes an equal share.
export function routeAt(route, t, shape = "curve", id) {
	const stretches = route.length - 1;
	const i = Math.min(stretches - 1, Math.max(0, Math.floor(t * stretches)));
	const s = t * stretches - i;
	const [a, b] = [route[i], route[i + 1]];
	if (shape in cornersOf) return along(cornersOf[shape](a, b, spreadOf(id)), s);
	const [c1, c2] = stretch(a, b);
	const u = 1 - s;
	return {
		x: u ** 3 * a.x + 3 * u * u * s * c1.x + 3 * u * s * s * c2.x + s ** 3 * b.x,
		y: u ** 3 * a.y + 3 * u * u * s * c1.y + 3 * u * s * s * c2.y + s ** 3 * b.y,
	};
}

// `steps + 1` points along the whole route, for testing it against a region.
export function routePoints(route, steps = 48, shape = "curve", id) {
	return Array.from({ length: steps + 1 }, (_, i) => routeAt(route, i / steps, shape, id));
}

const PITCH = 6;

// Where every tie sits and every edge runs. Nothing is stored: all of it follows from the ties'
// positions and where each edge's ends are.
//   ties  { id: { x, y } }                       the Document's ties
//   edges { id: { ties?: [tieId, …] } }          each edge's ordered ties
//   ends  { id: { from: { x, y }, to: { x, y } } }  each edge's output and input ports
// Returns `routes` (edge id → route, see above) and `ties` (tie id → { x, y, dir, axis, bar, edges }:
// the unit direction the bundle runs along, the unit axis across it, the two ends of its bar, and its edge ids in slot order).
export function tieLayout({ ties, edges, ends }, pitch = PITCH) {
	const listOf = (id) => (edges[id]?.ties ?? []).filter((tie) => tie in ties);
	const members = {}; // tie id → [{ edge, at }]: the edges through it and the index along their list
	for (const id of Object.keys(ends)) listOf(id).forEach((tie, at) => (members[tie] ??= []).push({ edge: id, at }));

	const placed = {}; // tie id → { dir, bar, edges, slots: { edge → slot } }
	const resolving = new Set();
	const centre = (tie) => ties[tie];

	// The point an edge arrives at `tie` from: its output port, or the previous tie's slot for it.
	const before = (edge, at) => {
		if (at === 0) return ends[edge].from;
		const previous = listOf(edge)[at - 1];
		return place(previous)?.slots[edge] ?? centre(previous); // a cycle of ties falls back to the centre
	};
	const after = (edge, at) => {
		const list = listOf(edge);
		return at + 1 < list.length ? centre(list[at + 1]) : ends[edge].to;
	};
	const mean = (points) => ({ x: points.reduce((s, p) => s + p.x, 0) / points.length, y: points.reduce((s, p) => s + p.y, 0) / points.length });

	function place(tie) {
		if (placed[tie]) return placed[tie];
		if (resolving.has(tie)) return null;
		resolving.add(tie);
		const through = members[tie] ?? [];
		const arrivals = through.map(({ edge, at }) => before(edge, at));
		const leaves = through.map(({ edge, at }) => after(edge, at));
		const [from, to] = [mean(arrivals), mean(leaves)];
		const length = Math.hypot(to.x - from.x, to.y - from.y);
		const dir = length > 1e-9 ? { x: (to.x - from.x) / length, y: (to.y - from.y) / length } : { x: 1, y: 0 };
		const axis = { x: -dir.y, y: dir.x };
		const order = through
			.map(({ edge }, i) => ({ edge, side: arrivals[i].x * axis.x + arrivals[i].y * axis.y }))
			.sort((a, b) => a.side - b.side || (a.edge < b.edge ? -1 : 1));
		const slots = {};
		order.forEach(({ edge }, i) => {
			const offset = (i - (order.length - 1) / 2) * pitch;
			slots[edge] = { x: centre(tie).x + axis.x * offset, y: centre(tie).y + axis.y * offset, dir };
		});
		const span = ((order.length - 1) / 2) * pitch;
		const bar = [-span, span].map((o) => ({ x: centre(tie).x + axis.x * o, y: centre(tie).y + axis.y * o }));
		resolving.delete(tie);
		return (placed[tie] = { dir, axis, bar, edges: order.map(({ edge }) => edge), slots });
	}

	for (const tie of Object.keys(ties).sort()) place(tie);
	const routes = Object.fromEntries(Object.keys(ends).map((id) => [id, [ends[id].from, ...listOf(id).map((tie) => placed[tie].slots[id]), ends[id].to]]));
	return {
		routes,
		ties: Object.fromEntries(Object.entries(placed).map(([id, { dir, axis, bar, edges }]) => [id, { ...ties[id], dir, axis, bar, edges }])),
	};
}

// The two ends of a tie's bar (from `tieLayout`), each pushed out along the axis by `padding`.
export function paddedBar({ bar, axis }, padding) {
	return [-1, 1].map((sign, i) => ({ x: bar[i].x + sign * axis.x * padding, y: bar[i].y + sign * axis.y * padding }));
}

// The edges a line drawn on the Board crosses, for the ⌥ drag. `routes` maps edge id → route. Returns
// null when it crosses none; else `edges` (ids, in the order given), `crossings` (edge id → index in
// that edge's tie list a new tie goes at: the stretch it was crossed on) and `at`, the mean of the
// crossing points, where the tie goes. An edge crossed more than once counts at its first crossing
// along the line.
export function crossedEdges({ from, to }, routes, steps = 48, shape = "curve") {
	const crossed = [];
	for (const [id, route] of Object.entries(routes)) {
		const points = routePoints(route, steps, shape, id);
		const stretches = route.length - 1;
		let first = null;
		for (let i = 1; i < points.length; i++) {
			const hit = intersection(from, to, points[i - 1], points[i]);
			if (hit && (!first || hit.along < first.along)) first = { ...hit, stretch: Math.min(stretches - 1, Math.floor(((i - 0.5) / steps) * stretches)) };
		}
		if (first) crossed.push({ id, ...first });
	}
	if (crossed.length === 0) return null;
	return {
		edges: crossed.map(({ id }) => id),
		crossings: Object.fromEntries(crossed.map(({ id, stretch }) => [id, stretch])),
		at: { x: crossed.reduce((s, c) => s + c.x, 0) / crossed.length, y: crossed.reduce((s, c) => s + c.y, 0) / crossed.length },
	};
}

// Where segment p→q meets segment a→b: the point and how far along p→q it is, or null.
function intersection(p, q, a, b) {
	const [rx, ry, sx, sy] = [q.x - p.x, q.y - p.y, b.x - a.x, b.y - a.y];
	const denominator = rx * sy - ry * sx;
	if (Math.abs(denominator) < 1e-12) return null;
	const along = ((a.x - p.x) * sy - (a.y - p.y) * sx) / denominator;
	const across = ((a.x - p.x) * ry - (a.y - p.y) * rx) / denominator;
	if (along < 0 || along > 1 || across < 0 || across > 1) return null;
	return { x: p.x + along * rx, y: p.y + along * ry, along };
}

// Pointer hit decisions share the same geometry as rendering, independent of event/DOM details.
export function tieAtPoint(point, ties, shown, { padding, width }) {
 const reach = Math.max(4, width);
 return Object.entries(ties).find(([id, tie]) => {
  if (!shown(id)) return false;
  const [a, b] = paddedBar(tie, padding);
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy)) <= reach;
 })?.[0];
}
export function tieOnRoute(point, list, route, { padding, pitch }) {
 const reach = padding + pitch;
 return list.map((tie, i) => ({ tie, distance: Math.hypot(route[i + 1].x - point.x, route[i + 1].y - point.y) })).filter((candidate) => candidate.distance <= reach).sort((a, b) => a.distance - b.distance)[0]?.tie;
}
export function tieGestureHint(crossed, target, edges) {
 if (!crossed) return "";
 if (target) {
  const adding = crossed.edges.filter((edge) => !edges[edge].ties?.includes(target)).length;
  return adding ? `add ${adding} edge${adding === 1 ? "" : "s"} to tie` : "";
 }
 const count = crossed.edges.length;
 return count === 1 ? "add a bend" : `tie ${count} edges`;
}
