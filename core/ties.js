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
