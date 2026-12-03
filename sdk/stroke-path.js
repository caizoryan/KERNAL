// draw-line's maths, pure: strokes drawn by hand (lists of points) made into an SVG path `d`.
//
// Each stroke is first thinned (Ramer–Douglas–Peucker): points closer than `tolerance` to the line
// through their neighbours are dropped, so a hand's wobble and the pointer's dense sampling leave
// only the points that shape the line. Then with `smoothing` "curves" a Catmull–Rom curve runs
// through what is left, written as cubic Béziers (C), and with "lines" straight lines join them
// (L). Each stroke is its own subpath (M).

// The distance from `p` to the segment a–b.
function distanceToSegment(p, a, b) {
	const dx = b.x - a.x;
	const dy = b.y - a.y;
	const length2 = dx * dx + dy * dy;
	const t = length2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2)) : 0;
	return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

// `points` with every point dropped that lies within `tolerance` of the simplified line, keeping
// the first and last (Ramer–Douglas–Peucker).
export function simplify(points, tolerance) {
	if (points.length < 3 || !(tolerance > 0)) return points.slice();
	const keep = new Array(points.length).fill(false);
	keep[0] = keep[points.length - 1] = true;
	const stack = [[0, points.length - 1]];
	while (stack.length) {
		const [first, last] = stack.pop();
		let farthest = -1;
		let distance = tolerance;
		for (let i = first + 1; i < last; i++) {
			const d = distanceToSegment(points[i], points[first], points[last]);
			if (d > distance) [farthest, distance] = [i, d];
		}
		if (farthest >= 0) {
			keep[farthest] = true;
			stack.push([first, farthest], [farthest, last]);
		}
	}
	return points.filter((_, i) => keep[i]);
}

const number = (value) => String(Math.round(value * 10) / 10);
const pair = ({ x, y }) => `${number(x)} ${number(y)}`;

// One stroke's subpath: "M" its first point, then "L" or "C" to each point after.
export function strokePath(points, { smoothing = "curves", tolerance = 2 } = {}) {
	const kept = simplify(points, tolerance);
	if (kept.length < 2) return "";
	let d = `M${pair(kept[0])}`;
	if (smoothing === "lines" || kept.length === 2) {
		for (const point of kept.slice(1)) d += ` L${pair(point)}`;
		return d;
	}
	// Catmull–Rom through the points, each piece as a Bézier: its handles a sixth of the way along
	// the line between its neighbours. The ends repeat themselves, so the curve starts and stops on them.
	const at = (i) => kept[Math.max(0, Math.min(kept.length - 1, i))];
	for (let i = 0; i < kept.length - 1; i++) {
		const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
		const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 };
		const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
		d += ` C${pair(c1)} ${pair(c2)} ${pair(p2)}`;
	}
	return d;
}

// Every stroke's subpath, one after another: the whole drawing's `d`.
export function strokesPath(strokes, options) {
	return (strokes ?? [])
		.map((stroke) => strokePath(stroke, options))
		.filter(Boolean)
		.join(" ");
}
