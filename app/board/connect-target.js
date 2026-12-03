// Where a connection dragged from an output lands (DOM-free). Dropped on an input port, it goes
// there. Dropped anywhere else, it goes to the node under the pointer, or else to the first node a ray
// from the output port through the pointer enters, so a drag that stops short of a node, aimed at it,
// still connects to it (after canvas-pi's `rayTarget`). On that node it takes the one input whose kind
// fits the output: marks dragged at a Frame go into its `marks`. With several that fit, the one named
// like the output, else the one nearest the pointer.

// Shorter drags (in Board units) don't guess a node along their ray.
export const MIN_RAY = 30;

// The nearest rect that the ray from `from` through `through` enters, by a slab test per rect.
// Rects containing `from` (the source) are skipped, and hits behind it don't count. rects:
// [{ id, x, y, width, height }]. The id, or null (also for a drag of no length).
export function rayTarget(from, through, rects) {
	const dx = through.x - from.x;
	const dy = through.y - from.y;
	if (!dx && !dy) return null;
	let best = null;
	let nearest = Infinity;
	for (const rect of rects) {
		if (inside(from, rect)) continue;
		let enter = -Infinity;
		let leave = Infinity;
		for (const [origin, d, lo, hi] of [
			[from.x, dx, rect.x, rect.x + rect.width],
			[from.y, dy, rect.y, rect.y + rect.height],
		]) {
			if (!d) {
				if (origin < lo || origin > hi) enter = Infinity; // parallel to this slab and outside it: a miss
				continue;
			}
			const [t1, t2] = [(lo - origin) / d, (hi - origin) / d];
			enter = Math.max(enter, Math.min(t1, t2));
			leave = Math.min(leave, Math.max(t1, t2));
		}
		if (enter > leave || enter < 0) continue;
		if (enter < nearest) (nearest = enter), (best = rect.id);
	}
	return best;
}

const inside = (point, rect) => point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height;

// The node a drag aims at: the last rect under `point` (drawn on top), else, once the drag is at least
// MIN_RAY long, the one rayTarget finds from `origin`. `rects` leaves out the source node.
export function aimedNode(origin, point, rects) {
	const over = rects.findLast((rect) => inside(point, rect));
	if (over) return over.id;
	return Math.hypot(point.x - origin.x, point.y - origin.y) >= MIN_RAY ? rayTarget(origin, point, rects) : null;
}

// The input of a node a connection from an output of `kind` takes: { input } (undefined for a node
// whose inputs aren't fixed, which takes the output's name), or null when none fits. `inputs` is
// [{ name, kind, point }]: a kind fits when it equals the output's, or either is undeclared.
export function aimedInput({ output, kind }, inputs, point) {
	if (inputs.length === 1 && inputs[0].name === undefined) return { input: undefined };
	const fitting = inputs.filter((input) => input.name !== undefined && (kind === undefined || input.kind === undefined || input.kind === kind));
	if (fitting.length === 0) return null;
	if (fitting.length === 1) return { input: fitting[0].name };
	const named = fitting.find((input) => input.name === output);
	if (named) return { input: named.name };
	const distance = (input) => (input.point ? Math.hypot(input.point.x - point.x, input.point.y - point.y) : Infinity);
	return { input: fitting.reduce((best, input) => (distance(input) < distance(best) ? input : best)).name };
}
