import polygonClipping from "../vendor/polygon-clipping/polygon-clipping.js";
import { absoluteSegments } from "../core/path-edit.js";

// Merges the shapes wired into it into one outline `d`, to wire into a path: where shapes overlap
// or touch, their inside lines go. Paths, polygons, quads, rects (rounded too) and circles count,
// with group transforms baked into their points; curves and arcs are drawn as short straight
// pieces at most `precision` long. Each subpath of a path is a shape of its own, so a hole cut
// by a subpath fills in. Text, images and lines are left out.

export const id = "union";
export const icon = "./icons/union.svg";

export const schema = { precision: { kind: "number", default: 1, min: 0.05 } };
export const inputs = { marks: { kind: "marks", collect: true }, precision: { kind: "number" } };
export const outputs = { d: { kind: "string" } };

export function transform({ marks, precision }) {
	const step = Math.max(0.05, Number(precision) || 1);
	const shapes = [];
	collect((marks ?? []).flat(Infinity), (p) => p, step, shapes);
	if (!shapes.length) return { d: "" };
	const merged = polygonClipping.union(...shapes.map((ring) => [ring]));
	// The clipping library winds holes opposite their outline, so SVG's nonzero rule keeps them open.
	return { d: merged.flatMap((polygon) => polygon.map((ring) => `M${ring.slice(0, -1).map(([x, y]) => `${n(x)} ${n(y)}`).join("L")}Z`)).join("") };
}

function collect(marks, apply, step, out) {
	for (const mark of marks) {
		if (!mark || typeof mark !== "object") continue;
		if (mark.type === "group") {
			const { x = 0, y = 0, originX = 0, originY = 0, rotation = 0, scale = 1, scaleX = 1, scaleY = 1 } = mark;
			const angle = (rotation * Math.PI) / 180, cos = Math.cos(angle), sin = Math.sin(angle);
			const local = ({ x: px, y: py }) => {
				const sx = (px - originX) * scale * scaleX, sy = (py - originY) * scale * scaleY;
				return apply({ x: x + originX + sx * cos - sy * sin, y: y + originY + sx * sin + sy * cos });
			};
			collect((mark.marks ?? []).flat(Infinity), local, step, out);
			continue;
		}
		for (const ring of rings(mark, step)) {
			const placed = ring.map(apply);
			if (placed.length >= 3 && placed.every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y))) out.push(placed.map(({ x, y }) => [x, y]));
		}
	}
}

// A mark's outlines as lists of points, in the mark's own coordinates.
function rings(mark, step) {
	if (mark.type === "polygon") return [mark.points ?? []];
	if (mark.type === "quad") return [mark.points?.slice(0, 4) ?? []];
	if (mark.type === "circle") return [arcPoints(mark.x, mark.y, mark.radius, 0, 2 * Math.PI, step)];
	if (mark.type === "rect") return [rectPoints(mark, step)];
	if (mark.type === "path") return pathRings(mark.d ?? "", step).map((ring) => ring.map(({ x, y }) => ({ x: x + (mark.x ?? 0), y: y + (mark.y ?? 0) })));
	return [];
}

function rectPoints({ x = 0, y = 0, width, height, cornerRadius = 0 }, step) {
	const r = Math.min(Math.max(0, cornerRadius), Math.abs(width) / 2, Math.abs(height) / 2);
	if (!(r > 0)) return [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }];
	const corner = (cx, cy, from) => arcPoints(cx, cy, r, from, from + Math.PI / 2, step);
	return [...corner(x + width - r, y + r, -Math.PI / 2), ...corner(x + width - r, y + height - r, 0), ...corner(x + r, y + height - r, Math.PI / 2), ...corner(x + r, y + r, Math.PI)];
}

function arcPoints(cx, cy, r, from, to, step) {
	const pieces = Math.max(2, Math.ceil((Math.abs(to - from) * r) / step));
	return Array.from({ length: pieces + 1 }, (_, i) => {
		const t = from + ((to - from) * i) / pieces;
		return { x: cx + r * Math.cos(t), y: cy + r * Math.sin(t) };
	});
}

// Each subpath as its points, curves and arcs cut into pieces at most `step` long.
function pathRings(d, step) {
	const out = [];
	let ring = [];
	let at = { x: 0, y: 0 };
	const close = () => {
		if (ring.length >= 3) out.push(ring);
		ring = [];
	};
	for (const { command, args } of absoluteSegments(d)) {
		if (command === "M") {
			close();
			at = { x: args[0], y: args[1] };
			ring.push(at);
		} else if (command === "L") ring.push((at = { x: args[0], y: args[1] }));
		else if (command === "C" || command === "Q") {
			const points = [at, ...Array.from({ length: args.length / 2 }, (_, i) => ({ x: args[2 * i], y: args[2 * i + 1] }))];
			const reach = points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - points[i].x, p.y - points[i].y), 0);
			const pieces = Math.max(1, Math.ceil(reach / step));
			for (let i = 1; i <= pieces; i++) ring.push(bezier(points, i / pieces));
			at = points.at(-1);
		} else if (command === "A") {
			ring.push(...arcSegment(at, args, step));
			at = { x: args[5], y: args[6] };
		} else if (command === "Z") {
			const start = ring[0];
			close();
			if (start) at = start;
		}
	}
	close();
	return out;
}

const bezier = (points, t) => {
	let level = points;
	while (level.length > 1) level = level.slice(1).map((p, i) => ({ x: level[i].x + (p.x - level[i].x) * t, y: level[i].y + (p.y - level[i].y) * t }));
	return level[0];
};

// An SVG arc from `from` as points after `from`, by the endpoint-to-centre conversion in the SVG spec (F.6.5).
function arcSegment(from, [rxIn, ryIn, rotation, large, sweep, x, y], step) {
	let rx = Math.abs(rxIn), ry = Math.abs(ryIn);
	if (!rx || !ry || (from.x === x && from.y === y)) return [{ x, y }];
	const phi = (rotation * Math.PI) / 180, cos = Math.cos(phi), sin = Math.sin(phi);
	const dx = (from.x - x) / 2, dy = (from.y - y) / 2;
	const x1 = cos * dx + sin * dy, y1 = -sin * dx + cos * dy;
	const grow = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
	if (grow > 1) (rx *= Math.sqrt(grow)), (ry *= Math.sqrt(grow));
	const sign = Boolean(large) === Boolean(sweep) ? -1 : 1;
	const k = sign * Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1) / (rx * rx * y1 * y1 + ry * ry * x1 * x1)));
	const cx1 = (k * rx * y1) / ry, cy1 = (-k * ry * x1) / rx;
	const cx = cos * cx1 - sin * cy1 + (from.x + x) / 2, cy = sin * cx1 + cos * cy1 + (from.y + y) / 2;
	const angle = (ux, uy, vx, vy) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
	const start = angle(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry);
	let delta = angle((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry);
	if (!sweep && delta > 0) delta -= 2 * Math.PI;
	else if (sweep && delta < 0) delta += 2 * Math.PI;
	const pieces = Math.max(1, Math.ceil((Math.abs(delta) * Math.max(rx, ry)) / step));
	return Array.from({ length: pieces }, (_, i) => {
		const t = start + (delta * (i + 1)) / pieces;
		const ex = rx * Math.cos(t), ey = ry * Math.sin(t);
		return { x: cos * ex - sin * ey + cx, y: sin * ex + cos * ey + cy };
	});
}

const n = (value) => Math.round(value * 100) / 100;
