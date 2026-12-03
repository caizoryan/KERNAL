// Geometry adapters for the shared point editor: normalized path commands or polygon anchors.
import {
	absoluteSegments, appendToPath, closeSubpath, moveControl, movePathPoints, nearestOnPath, openSubpath,
	pathAnchors, pathHandles, removePathPoints, splitPathAt, toggleSmooth,
} from "./path-data.js";
import { formatPoints, insertPoint, movePoints, nearestOnPolyline, parsePoints, removePoints } from "./polygon-points.js";

const near = (a, b) => Math.abs(a.x - b.x) < 1e-3 && Math.abs(a.y - b.y) < 1e-3;
const pathKey = (type, { segment, index }) => `${type}${segment}:${index}`;
const pathPoints = new Map();

function pathList(d) {
	const previous = pathPoints.get(d);
	if (previous) return previous;
	const segments = absoluteSegments(d);
	const anchors = pathAnchors(d).map((anchor) => ({ ...anchor, kind: "anchor", key: pathKey("a", anchor) }));
	const starts = [];
	let at = { x: 0, y: 0 };
	let start = at;
	segments.forEach(({ command, args }, index) => {
		starts[index] = at;
		if (command === "M") at = start = { x: args[0], y: args[1] };
		else if (command === "Z") at = start;
		else at = { x: args.at(-2), y: args.at(-1) };
	});
	const controls = pathHandles(d).filter((point) => point.kind === "control").map((point) => {
		const { command, args } = segments[point.segment];
		const end = { x: args.at(-2), y: args.at(-1) };
		const before = starts[point.segment];
		const links = command === "Q" ? [before, end] : [point.index === 0 ? before : end];
		return { ...point, key: pathKey("c", point), links };
	});
	const list = [...anchors, ...controls];
	if (pathPoints.size >= 32) pathPoints.delete(pathPoints.keys().next().value);
	pathPoints.set(d, list);
	return list;
}

export const pathPointAdapter = {
	list: pathList,
	nearest: nearestOnPath,
	insert: (d, hit) => splitPathAt(d, hit.segment, hit.t),
	move: (d, points, dx, dy, mirror) => points.length === 1 && points[0].kind === "control"
		? moveControl(d, points[0], dx, dy, { mirror })
		: movePathPoints(d, points, dx, dy),
	remove: (d, points) => removePathPoints(d, points.filter((point) => point.kind === "anchor")),
	smooth: toggleSmooth,
	open: openSubpath,
	close: closeSubpath,
	append: (d, at, { from, control, startControl } = {}) => appendToPath(d, at, { from, control, startControl }),
};

const polygons = new Map();
function polygonList({ points, closed }) {
	const key = JSON.stringify([points, closed]);
	const previous = polygons.get(key);
	if (previous) return previous;
	const coordinates = parsePoints(points);
	const list = coordinates.map((point, index) => ({
		...point, index, key: `a${index}`, kind: "anchor", subpath: 0, first: index === 0, last: index === coordinates.length - 1, closed,
	}));
	if (polygons.size >= 32) polygons.delete(polygons.keys().next().value);
	polygons.set(key, list);
	return list;
}

const rewrite = (geometry, points) => ({ ...geometry, points: formatPoints(points) });

export const polygonPointAdapter = {
	list: polygonList,
	nearest: (geometry, at) => nearestOnPolyline(polygonList(geometry), geometry.closed, at),
	insert: (geometry, hit) => rewrite(geometry, insertPoint(polygonList(geometry), hit.index, hit)),
	move: (geometry, points, dx, dy) => rewrite(geometry, movePoints(polygonList(geometry), points.map((p) => p.index), dx, dy)),
	remove: (geometry, points) => rewrite(geometry, removePoints(polygonList(geometry), points.map((p) => p.index), geometry.closed ? 3 : 2)),
	open(geometry, anchor) {
		if (!geometry.closed) return geometry;
		const points = polygonList(geometry);
		return rewrite({ ...geometry, closed: false }, [...points.slice(anchor.index + 1), ...points.slice(0, anchor.index + 1)]);
	},
	close: (geometry) => polygonList(geometry).length >= 3 ? { ...geometry, closed: true } : geometry,
	append(geometry, at, { from } = {}) {
		const points = polygonList(geometry);
		const placed = from?.first && !from.last ? [at, ...points] : [...points, at];
		return rewrite({ ...geometry, closed: false }, placed);
	},
};

export function remapSelection(keys, before, after) {
	const next = new Set();
	for (const key of keys) {
		const old = before.find((point) => point.key === key);
		const current = old && after.find((point) => point.kind === old.kind && near(point, old));
		if (current) next.add(current.key);
	}
	return next;
}
