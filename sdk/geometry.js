// Shared affine matrices, path points, and mark bounds for Core components and the renderers.

export const IDENTITY = [1, 0, 0, 1, 0, 0];

// m · n: n's carrying, then m's.
export const multiply = (m, n) => [
	m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
	m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
	m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];

export const applyMatrix = (m, { x, y }) => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });

// The matrix that undoes m, or null when m flattens everything (a scale of 0).
export function invert(m) {
	const det = m[0] * m[3] - m[1] * m[2];
	if (!det) return null;
	const [a, b, c, d] = [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det];
	return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])];
}

// How much m scales lengths, on average over the two axes.
export const matrixScale = (m) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;

// An offset in m's outer points (a drag across the Frame) as an offset in its inner points.
export function innerOffset(m, dx, dy) {
	const inverse = m && invert(m);
	if (!inverse) return [dx, dy];
	return [inverse[0] * dx + inverse[2] * dy, inverse[1] * dx + inverse[3] * dy];
}

// A group mark's matrix, its children's points to its own: its `matrix` (when it has one), then
// scaled (`scale`, and `scaleX`/`scaleY` on top) and rotated about (originX, originY), then moved
// by (x, y). The canvas and SVG renderers draw a group the same way.
export function groupMatrix({ x = 0, y = 0, rotation = 0, scale = 1, scaleX = 1, scaleY = 1, originX = 0, originY = 0, matrix }) {
	const [sin, cos] = [Math.sin((rotation * Math.PI) / 180), Math.cos((rotation * Math.PI) / 180)];
	const [sx, sy] = [scale * scaleX, scale * scaleY];
	const [a, b, c, d] = [cos * sx, sin * sx, -sin * sy, cos * sy];
	const base = [a, b, c, d, x + originX - (a * originX + c * originY), y + originY - (b * originX + d * originY)];
	return (matrix ? multiply(base, matrix) : base).map((value) => value === 0 ? 0 : value);
}

export const translation = (x = 0, y = 0) => [1, 0, 0, 1, x, y];

// The box a mark covers, { left, top, right, bottom } in its own coordinates, or null when it covers
// nothing. A circle is its centre ± radius; rects, text and images are x, y, width, height (an
// image's height follows its aspect ratio once loaded, or its bitmap source's at once, and is square until then); a line, quad or polygon is its points; a group is its
// children's boxes carried through its own `matrix` (when it has one) and then its move, rotate and scale (`scaleX`/`scaleY` stretch each axis on top of `scale`).
export function markBounds(mark) {
	if (!mark) return null;
	if (mark.type === "circle") return { left: mark.x - mark.radius, top: mark.y - mark.radius, right: mark.x + mark.radius, bottom: mark.y + mark.radius };
	if (mark.type === "line" || mark.type === "quad" || mark.type === "polygon") return pointsBounds(mark.points ?? []);
	if (mark.type === "path") return pointsBounds(pathPoints(mark.d ?? "").map(({ x, y }) => ({ x: x + (mark.x ?? 0), y: y + (mark.y ?? 0) })));
	if (mark.type === "group") {
		const inner = unionBounds((mark.marks ?? []).map(markBounds));
		if (!inner) return null;
		const m = groupMatrix(mark);
		return pointsBounds([[inner.left, inner.top], [inner.right, inner.top], [inner.right, inner.bottom], [inner.left, inner.bottom]].map(([x, y]) => applyMatrix(m, { x, y })));
	}
	if (typeof mark.x !== "number" || typeof mark.y !== "number" || typeof mark.width !== "number") return null;
	const height = mark.height ?? (mark.type === "image" ? mark.width * ((mark.source?.width ? mark.source.height / mark.source.width : null) ?? 1) : mark.width);
	return { left: mark.x, top: mark.y, right: mark.x + mark.width, bottom: mark.y + height };
}

export function unionBounds(boxes) {
	const present = boxes.filter(Boolean);
	if (!present.length) return null;
	return {
		left: Math.min(...present.map((box) => box.left)),
		top: Math.min(...present.map((box) => box.top)),
		right: Math.max(...present.map((box) => box.right)),
		bottom: Math.max(...present.map((box) => box.bottom)),
	};
}

// The points an SVG path's commands pass through or pull towards: endpoints and control points.
// An arc counts only its endpoints, so a bulging arc's box may fall short of the curve.
const ARGS = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
export function pathPoints(d) {
	const points = [];
	let at = { x: 0, y: 0 };
	let start = at;
	for (const [, letter, args] of String(d).matchAll(/([MLHVCSQTAZ])([^MLHVCSQTAZ]*)/gi)) {
		const command = letter.toUpperCase();
		const relative = letter !== command;
		const numbers = (args.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
		if (command === "Z") {
			at = start;
			continue;
		}
		for (let i = 0; i + ARGS[command] <= numbers.length; i += ARGS[command]) {
			const n = numbers.slice(i, i + ARGS[command]);
			const pairs =
				command === "H" ? [[n[0], relative ? 0 : at.y]] : command === "V" ? [[relative ? 0 : at.x, n[0]]] : command === "A" ? [[n[5], n[6]]] : Array.from({ length: n.length / 2 }, (_, k) => [n[2 * k], n[2 * k + 1]]);
			const placed = pairs.map(([x, y]) => (relative ? { x: at.x + x, y: at.y + y } : { x, y }));
			points.push(...placed);
			at = placed.at(-1);
			if (command === "M" && i === 0) start = at;
		}
	}
	return points;
}

export const pointsBounds = (points) =>
	points.length ? { left: Math.min(...points.map((p) => p.x)), top: Math.min(...points.map((p) => p.y)), right: Math.max(...points.map((p) => p.x)), bottom: Math.max(...points.map((p) => p.y)) } : null;

