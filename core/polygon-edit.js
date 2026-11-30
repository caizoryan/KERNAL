// Editing a polygon's or polyline's `points` by hand. Every point is an anchor and there are no
// control points, so the list is `[{ x, y }]` and each function returns a new one.

const round = (value) => Number(value.toFixed(3));

// "x,y x,y" (or any run of numbers) → [{ x, y }]; a trailing odd number is dropped.
export function parsePoints(text) {
	const numbers = (String(text).match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
	const points = [];
	for (let i = 0; i + 1 < numbers.length; i += 2) points.push({ x: numbers[i], y: numbers[i + 1] });
	return points;
}

export const formatPoints = (points) => points.map(({ x, y }) => `${round(x)},${round(y)}`).join(" ");

// The point on the edges nearest `point`: `{ index, t, x, y, distance }`, index being the edge's
// start point. A closed list also has the edge from its last point back to its first.
export function nearestOnPolyline(points, closed, point) {
	if (points.length < 2) return null;
	let best = null;
	const edges = closed ? points.length : points.length - 1;
	for (let index = 0; index < edges; index++) {
		const a = points[index];
		const b = points[(index + 1) % points.length];
		const [dx, dy] = [b.x - a.x, b.y - a.y];
		const length = dx * dx + dy * dy;
		const t = length ? Math.min(1, Math.max(0, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length)) : 0;
		const [x, y] = [a.x + dx * t, a.y + dy * t];
		const distance = Math.hypot(point.x - x, point.y - y);
		if (!best || distance < best.distance) best = { index, t, x, y, distance };
	}
	return best;
}

// points with `point` inserted after `index`.
export const insertPoint = (points, index, { x, y }) => [...points.slice(0, index + 1), { x, y }, ...points.slice(index + 1)];

// points without those indices; unchanged if fewer than `min` would be left.
export function removePoints(points, indices, min = 0) {
	const gone = new Set(indices);
	const rest = points.filter((_, i) => !gone.has(i));
	return rest.length < min ? points : rest;
}

// points with those indices moved by (dx, dy), each once.
export function movePoints(points, indices, dx, dy) {
	const moving = new Set(indices);
	return points.map((p, i) => (moving.has(i) ? { x: p.x + dx, y: p.y + dy } : p));
}
