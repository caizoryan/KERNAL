// Edge routes. DOM-free: board.js draws and hit-tests with these.
//
// A route is the points an edge is drawn through: its output port, any ties in between, then its
// input port. A port is a bare `{ x, y }` (the edge leaves/arrives horizontally); a tie slot carries
// `dir`, the unit vector the bundle runs along there. Each stretch between neighbours is a cubic Bézier.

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

// The SVG path of a route: `M … C … C …`.
export function routePath(route) {
	let d = `M ${route[0].x} ${route[0].y}`;
	for (let i = 1; i < route.length; i++) {
		const [c1, c2] = stretch(route[i - 1], route[i]);
		d += ` C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${route[i].x} ${route[i].y}`;
	}
	return d;
}

// The point a fraction `t` of the way along the route, by parameter: each stretch takes an equal share.
export function routeAt(route, t) {
	const stretches = route.length - 1;
	const i = Math.min(stretches - 1, Math.max(0, Math.floor(t * stretches)));
	const s = t * stretches - i;
	const [a, b] = [route[i], route[i + 1]];
	const [c1, c2] = stretch(a, b);
	const u = 1 - s;
	return {
		x: u ** 3 * a.x + 3 * u * u * s * c1.x + 3 * u * s * s * c2.x + s ** 3 * b.x,
		y: u ** 3 * a.y + 3 * u * u * s * c1.y + 3 * u * s * s * c2.y + s ** 3 * b.y,
	};
}

// `steps + 1` points along the whole route, for testing it against a region.
export function routePoints(route, steps = 48) {
	return Array.from({ length: steps + 1 }, (_, i) => routeAt(route, i / steps));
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
export function crossedEdges({ from, to }, routes, steps = 48) {
	const crossed = [];
	for (const [id, route] of Object.entries(routes)) {
		const points = routePoints(route, steps);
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
