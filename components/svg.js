// A pasted SVG drawn as vector marks: the `svg` source read into path, rect, circle, line and
// polygon marks (core/svg-marks.js), its viewBox fitted to a box whose top-left (before turning)
// is at (x, y), `width` points wide (its height follows the viewBox's aspect), turned `rotation`
// degrees about its centre. Strokes scale with it, as in SVG.

import { mountBox, mountDots, moveXY } from "../core/handles.js";
import { svgMarks } from "../core/svg-marks.js";

export const id = "svg";
export const icon = "./icons/svg.svg";

const SAMPLE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="#d46883"/><rect x="30" y="30" width="40" height="40" fill="#161616"/></svg>`;

export const schema = {
	svg: { kind: "string", default: SAMPLE, multiline: true },
	x: { kind: "number", default: 50, group: "transform" },
	y: { kind: "number", default: 50, group: "transform" },
	width: { kind: "number", default: 100, min: 0, group: "transform" },
	rotation: { kind: "number", default: 0, group: "transform" },
};

export const inputs = {
	svg: { kind: "string" },
	x: { kind: "number" },
	y: { kind: "number" },
	width: { kind: "number" },
	rotation: { kind: "number" },
};

export const outputs = {
	marks: { kind: "marks" },
	height: { kind: "number" },
	handle: { kind: "handle" },
};

// The last source read, kept so moving, scaling and turning (and the Handle) don't parse again.
let last = { source: null, read: null };
const read = (source) => {
	if (last.source !== source) last = { source, read: svgMarks(source) };
	return last.read;
};

export const transform = (inputs) => {
	const { marks, viewBox } = read(String(inputs.svg ?? ""));
	const { width, x, y, rotation = 0 } = inputs;
	const height = width * svgAspect(inputs.svg);
	if (!viewBox || !marks.length) return { height, handle: handle(inputs), marks: [] };
	// The viewBox mapped onto the box: one scale keeps its aspect, as the box already does.
	const s = width / viewBox.width;
	return {
		height,
		handle: handle(inputs),
		marks: [{ type: "group", x, y, rotation, originX: width / 2, originY: height / 2, marks: [{ type: "group", matrix: [s, 0, 0, s, -viewBox.x * s, -viewBox.y * s], marks }] }],
	};
};

// The SVG's aspect ratio (height ÷ width): its viewBox's, else its width and height attributes',
// else square.
export function svgAspect(svg) {
	const { viewBox } = read(String(svg ?? ""));
	return viewBox ? viewBox.height / viewBox.width : 1;
}

const turn = ({ x, y }, degrees) => {
	const [sin, cos] = [Math.sin((degrees * Math.PI) / 180), Math.cos((degrees * Math.PI) / 180)];
	return { x: x * cos - y * sin, y: x * sin + y * cos };
};

// The box's centre, and a point given as fractions of the box (0–1 across, 0–1 down) carried
// through the turn, in the Frame's points.
const centreOf = ({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 });
const boxPoint = (fields, fx, fy) => {
	const centre = centreOf(fields);
	const at = turn({ x: (fx - 0.5) * fields.width, y: (fy - 0.5) * fields.height }, fields.rotation ?? 0);
	return { x: centre.x + at.x, y: centre.y + at.y };
};

// Whether a point in the Frame's points is on the (turned) box.
export function onBox(fields, point) {
	const centre = centreOf(fields);
	const local = turn({ x: point.x - centre.x, y: point.y - centre.y }, -(fields.rotation ?? 0));
	return Math.abs(local.x) <= fields.width / 2 && Math.abs(local.y) <= fields.height / 2;
}

const GRIP_AT = { nw: [0, 0], n: [0.5, 0], ne: [1, 0], e: [1, 0.5], se: [1, 1], s: [0.5, 1], sw: [0, 1], w: [0, 0.5] };

// Dragging a grip scales the box, aspect kept: the drag (turned into the box's own axes) is read
// along the line from the opposite grip to this one, and the opposite grip stays where it is.
// `fields` is { x, y, width, height, rotation }; only `width` and, to hold the anchor, `x`/`y` are
// edited. With `x` or `y` wired it scales from its top-left instead. A wired `width` edits nothing.
export function scaledSvg(fields, grip, dx, dy, wired) {
	if (wired.includes("width") || !fields.width) return {};
	const [fx, fy] = GRIP_AT[grip];
	const [ax, ay] = [1 - fx, 1 - fy];
	const reach = { x: (fx - ax) * fields.width, y: (fy - ay) * fields.height };
	const drawn = turn({ x: dx, y: dy }, -(fields.rotation ?? 0));
	const ratio = Math.max(0.01, 1 + (reach.x * drawn.x + reach.y * drawn.y) / (reach.x ** 2 + reach.y ** 2));
	const width = fields.width * ratio;
	if (wired.includes("x") || wired.includes("y")) return { width };
	const height = fields.height * ratio;
	const anchor = boxPoint(fields, ax, ay);
	const offset = turn({ x: (ax - 0.5) * width, y: (ay - 0.5) * height }, fields.rotation ?? 0);
	return { width, x: anchor.x - offset.x - width / 2, y: anchor.y - offset.y - height / 2 };
}

// Dragging the rotate dot turns the box about its centre by the angle the drag sweeps around it
// from `start`, kept within ±180°. The centre doesn't depend on `rotation`, so `x`/`y` stay put.
export function turnedSvg(fields, start, dx, dy, wired) {
	if (wired.includes("rotation")) return {};
	const centre = centreOf(fields);
	const swept = Math.atan2(start.y + dy - centre.y, start.x + dx - centre.x) - Math.atan2(start.y - centre.y, start.x - centre.x);
	const turned = ((((swept * 180) / Math.PI + 180) % 360) + 360) % 360 - 180;
	return { rotation: (fields.rotation ?? 0) + turned };
}

// The rotate dot sits this many client pixels above the box's top edge, whatever the zoom.
const ROTATE_GAP = 20;

// The Handle (ADR 0008; movable, ADR 0012): a box turned with the SVG. Its body moves `x`/`y`, its
// edges and corners scale it (aspect kept), and a dot above it turns `rotation`. Wired fields are
// left alone.
const withHeight = (fields) => ({ ...fields, rotation: fields.rotation ?? 0, height: fields.width * svgAspect(String(fields.svg ?? "")) });

const handle = (inputs) => ({
	hit: (point) => onBox(withHeight(inputs), point),
	move: moveXY,
	mount(ctx) {
		const { wired } = ctx;
		const current = () => withHeight(ctx.inputs());
		const root = document.createElement("div");
		root.className = "svg-handle";
		const box = mountBox(
			{ ...ctx, current },
			{
				bounds: () => {
					const { x, y, width, height } = current();
					return { left: x, top: y, width, height };
				},
				move: (origin, dx, dy) => moveXY(origin, dx, dy, wired()),
				resize: (grip) => (origin, dx, dy) => scaledSvg(origin, grip, dx, dy, wired()),
			},
		);
		box.style.transformOrigin = "50% 50%";
		ctx.track(() => (box.style.transform = `rotate(${current().rotation}deg)`));
		const rotateAt = (fields) => {
			const top = boxPoint(fields, 0.5, 0);
			const out = turn({ x: 0, y: -ROTATE_GAP / ctx.scale() }, fields.rotation);
			return { x: top.x + out.x, y: top.y + out.y };
		};
		const rotate = mountDots(
			{ ...ctx, current },
			{ dots: () => [{ key: "rotate", ...rotateAt(current()), fields: (origin, dx, dy) => turnedSvg(origin, rotateAt(origin), dx, dy, wired()) }] },
		);
		root.append(box, rotate);
		return root;
	},
});
