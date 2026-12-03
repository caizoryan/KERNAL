// Flatten Marks into shared rings and paths for vector and typography components.
import { applyMatrix, groupMatrix, IDENTITY, multiply } from "./geometry.js";
import { samplePath } from "./path-data.js";

const outlines = new WeakMap();
const finite = ({ x, y }) => Number.isFinite(x) && Number.isFinite(y);

// Immutable mark identity lets the two forms share the expensive local curve sampling.
function ownLines(mark, step) {
	if (!outlines.has(mark)) outlines.set(mark, new Map());
	const byStep = outlines.get(mark);
	if (byStep.has(step)) return byStep.get(step);
	const lines = localLines(mark, step);
	if (byStep.size >= 4) byStep.delete(byStep.keys().next().value);
	byStep.set(step, lines);
	return lines;
}

function localLines(mark, step) {
	if (mark.type === "path") return samplePath(mark.d ?? "", step).map(({ points, closed }) => ({
		points: points.map(({ x, y }) => ({ x: x + (mark.x ?? 0), y: y + (mark.y ?? 0) })), closed,
	}));
	if (mark.type === "line") return [{ points: mark.points ?? [], closed: false }];
	let points;
	switch (mark.type) {
		case "polygon": points = mark.points ?? []; break;
		case "quad": points = mark.points?.slice(0, 4) ?? []; break;
		case "circle": points = arcPoints(mark.x, mark.y, mark.radius, 0, 2 * Math.PI, step); break;
		case "rect": points = rectPoints(mark, step); break;
		default: return [];
	}
	return [{ points, closed: true }];
}

function collect(marks, step, add) {
	const resolution = Math.max(0.05, Number(step) || 1);
	const walk = (values, matrix) => {
		for (const mark of values ?? []) {
			if (!mark || typeof mark !== "object") continue;
			if (Array.isArray(mark)) walk(mark, matrix);
			else if (mark.type === "group") walk(mark.marks, multiply(matrix, groupMatrix(mark)));
			else {
				const lines = ownLines(mark, resolution).map(({ points, closed }) => ({
					points: points.map((point) => applyMatrix(matrix, point)), closed,
				})).filter(({ points }) => points.every(finite));
				add(mark, lines);
			}
		}
	};
	walk(marks, IDENTITY);
}

export function markShapes(marks, step) {
	const out = [];
	collect(marks, step, (mark, lines) => {
		if (mark.type === "line") return;
		const rings = lines.filter(({ points }) => points.length >= 3).map(({ points }) => points.map(({ x, y }) => [x, y]));
		if (rings.length) out.push({ mark, rings });
	});
	return out;
}

export function markLines(marks, step) {
	const out = [];
	collect(marks, step, (_mark, lines) => {
		for (const line of lines) if (line.points.length >= 2) out.push(line);
	});
	return out;
}

function rectPoints({ x = 0, y = 0, width, height, cornerRadius = 0 }, step) {
	const r = Math.min(Math.max(0, cornerRadius), Math.abs(width) / 2, Math.abs(height) / 2);
	if (!(r > 0)) return [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }];
	const corner = (cx, cy, from) => arcPoints(cx, cy, r, from, from + Math.PI / 2, step);
	return [...corner(x + width - r, y + r, -Math.PI / 2), ...corner(x + width - r, y + height - r, 0), ...corner(x + r, y + height - r, Math.PI / 2), ...corner(x + r, y + r, Math.PI)];
}

function arcPoints(cx, cy, r, from, to, step) {
	const pieces = Math.min(16384, Math.max(2, Math.ceil((Math.abs(to - from) * r) / step)));
	return Array.from({ length: pieces + 1 }, (_, i) => {
		const t = from + ((to - from) * i) / pieces;
		return { x: cx + r * Math.cos(t), y: cy + r * Math.sin(t) };
	});
}


// Collecting inputs can be rebuilt around the same Marks. Compare their leaves and the geometry
// parameters so a styling edit need not repeat a polygon operation.
export function memoMarkGeometry(compute) {
	const cache = [];
	return (marks, ...parameters) => {
		const shapes = (marks ?? []).flat(Infinity);
		const found = cache.find((entry) =>
			entry.shapes.length === shapes.length && shapes.every((shape, i) => shape === entry.shapes[i]) &&
			parameters.length === entry.parameters.length && parameters.every((value, i) => Object.is(value, entry.parameters[i])),
		);
		if (found) return found.value;
		const value = compute(shapes, ...parameters);
		cache.push({ shapes, parameters, value });
		if (cache.length > 12) cache.shift();
		return value;
	};
}
