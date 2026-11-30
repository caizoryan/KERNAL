import { markBounds, mountBox, mountDots, moveXY } from "../../core/handles.js";
import { formatPoints, parsePoints } from "../../core/polygon-edit.js";
import { mountPointEditor } from "../../core/point-editor.js";
// A polygon mark: a closed list of straight-edged points, "x,y x,y …", turned `rotation` degrees
// about the centre of their box and drawn moved by (x, y). It fills, strokes, or both. The polygon
// mark itself has no x/y or rotation, so the component bakes both into its points (as the other
// point-list marks are).

export const id = "polygon";
export const icon = "../icons/polygon.svg";

export const schema = {
	points: { kind: "string", default: "0,100 50,0 100,100" },
	x: { kind: "number", default: 50, group: "transform" },
	y: { kind: "number", default: 50, group: "transform" },
	rotation: { kind: "number", default: 0, group: "transform" },
	strokeWeight: { kind: "number", default: 1, min: 0, group: "style" },
	stroke: { kind: "colour", default: "black", group: "style" },
	fill: { kind: "colour", default: "#d46883", group: "style" },
	lineJoin: { kind: "choice", options: ["miter", "round", "bevel"], default: "miter", group: "style" },
};

export const inputs = {
	points: { kind: "string" },
	x: { kind: "number" },
	y: { kind: "number" },
	rotation: { kind: "number" },
	strokeWeight: { kind: "number" },
	fill: { kind: "colour" },
	stroke: { kind: "colour" },
};

export const outputs = {
	marks: { kind: "marks" },
};

// The centre of the points' box, in their own coordinates: what `rotation` turns them about.
export function pivotOf(points) {
	const box = markBounds({ type: "polygon", points });
	return box ? { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 } : { x: 0, y: 0 };
}

const turn = ({ x, y }, degrees) => {
	const [sin, cos] = [Math.sin((degrees * Math.PI) / 180), Math.cos((degrees * Math.PI) / 180)];
	return { x: x * cos - y * sin, y: x * sin + y * cos };
};

// A point of the polygon's own coordinates in the Frame's: turned about the pivot, moved by (x, y).
const placer = ({ points, x = 0, y = 0, rotation = 0 }) => {
	const pivot = pivotOf(parsePoints(points ?? ""));
	return (p) => {
		const t = turn({ x: p.x - pivot.x, y: p.y - pivot.y }, rotation ?? 0);
		return { x: t.x + pivot.x + (x ?? 0), y: t.y + pivot.y + (y ?? 0) };
	};
};

// The polygon's points turned and moved, the Frame's points.
export const placedPoints = (fields) => parsePoints(fields.points ?? "").map(placer(fields));

// When the points change under a turned polygon their pivot moves, which would swing the whole
// shape; this is the x/y that keeps every unchanged point where it was: X + (I − R)(c − c′).
// Nothing while x or y is wired, or unturned.
export function heldXY(origin, points, wired = []) {
	const rotation = origin.rotation ?? 0;
	if (!rotation || wired.includes("x") || wired.includes("y")) return {};
	const [c, next] = [pivotOf(parsePoints(origin.points ?? "")), pivotOf(parsePoints(points))];
	const d = { x: c.x - next.x, y: c.y - next.y };
	const t = turn(d, rotation);
	return { x: (origin.x ?? 0) + d.x - t.x, y: (origin.y ?? 0) + d.y - t.y };
}

export const transform = (inputs, data = {}) => {
	const mark = {
		type: "polygon",
		points: placedPoints(inputs),
		fill: inputs.fill,
		stroke: inputs.stroke,
		strokeWeight: inputs.strokeWeight,
		lineJoin: data.lineJoin,
	};
	return { marks: [mark], handle: handle(inputs) };
};

// Resizing from a grip of the box over the points: the held side(s) follow the drag and the
// opposite side stays put, by scaling every point about that side (x and y are left alone). ⇧ keeps
// the proportions. A side never comes nearer than one point to its opposite. Nothing changes while
// `points` is wired.
export function resizedPolygon(origin, grip, dx, dy, wired, uniform = false) {
	if (wired.includes("points")) return {};
	const box = markBounds({ type: "polygon", points: placedPoints(origin) });
	if (!box) return {};
	const h = grip.includes("e") ? 1 : grip.includes("w") ? -1 : 0;
	const v = grip.includes("s") ? 1 : grip.includes("n") ? -1 : 0;
	const [width, height] = [box.right - box.left, box.bottom - box.top];
	const ratio = (size, side, d) => (side && size > 0 ? Math.max(1, size + side * d) / size : 1);
	let [sx, sy] = [ratio(width, h, dx), ratio(height, v, dy)];
	if (uniform) sx = sy = h && v ? (sx + sy) / 2 : h ? sx : sy;
	if (sx === 1 && sy === 1) return {};
	const fixed = (side, low, high) => (side === 1 ? low : side === -1 ? high : (low + high) / 2);
	const cx = fixed(h, box.left, box.right) - (origin.x ?? 0);
	const cy = fixed(v, box.top, box.bottom) - (origin.y ?? 0);
	const points = parsePoints(origin.points ?? "").map((p) => ({ x: cx + (p.x - cx) * sx, y: cy + (p.y - cy) * sy }));
	return { points: formatPoints(points) };
}

// resizedPolygon read in the turned polygon's own axes, x/y moved so the held side stays put.
export function resizedTurnedPolygon(origin, grip, dx, dy, wired, uniform = false) {
	const local = turn({ x: dx, y: dy }, -(origin.rotation ?? 0));
	const out = resizedPolygon({ ...origin, rotation: 0 }, grip, local.x, local.y, wired, uniform);
	return out.points ? { ...out, ...heldXY(origin, out.points, wired) } : out;
}

// Dragging the rotate dot turns the polygon about its pivot by the angle the drag sweeps around it
// from `start`, kept within ±180°. The pivot doesn't move, so x/y stay put.
export function turnedPolygon(origin, start, dx, dy, wired) {
	if (wired.includes("rotation")) return {};
	const pivot = pivotOf(parsePoints(origin.points ?? ""));
	const centre = { x: pivot.x + (origin.x ?? 0), y: pivot.y + (origin.y ?? 0) };
	const swept = Math.atan2(start.y + dy - centre.y, start.x + dx - centre.x) - Math.atan2(start.y - centre.y, start.x - centre.x);
	const turned = ((((swept * 180) / Math.PI + 180) % 360) + 360) % 360 - 180;
	return { rotation: (origin.rotation ?? 0) + turned };
}

// The unturned box over the points, moved by (x, y): the Handle box, turned about its centre by CSS.
const boundsOf = (inputs) => {
	const box = markBounds({ type: "polygon", points: placedPoints({ ...inputs, rotation: 0 }) });
	return box ? { left: box.left, top: box.top, width: box.right - box.left, height: box.bottom - box.top } : { left: 0, top: 0, width: 0, height: 0 };
};

// The rotate dot sits this many client pixels above the box's top edge, whatever the zoom.
const ROTATE_GAP = 20;

// The Handle (ADR 0008; movable, ADR 0012): a box turned with the polygon that moves `x`/`y`,
// resizes from its grips (resizedTurnedPolygon), and a dot above it turns `rotation`. Double-clicking
// it turns on Point editing (core/point-editor.js); double-click again or Escape to go back. Wired
// fields are left alone; a wired `points` is read-only.
const handle = (inputs) => ({
	hit: (point) => {
		const pivot = pivotOf(parsePoints(inputs.points ?? ""));
		const [ox, oy] = [inputs.x ?? 0, inputs.y ?? 0];
		const t = turn({ x: point.x - ox - pivot.x, y: point.y - oy - pivot.y }, -(inputs.rotation ?? 0));
		const box = markBounds({ type: "polygon", points: placedPoints({ ...inputs, rotation: 0 }) });
		const [x, y] = [t.x + pivot.x + ox, t.y + pivot.y + oy];
		return !!box && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
	},
	move: moveXY,
	mount(ctx) {
		const { inputs: current, wired } = ctx;
		let editing = false;
		let editor = null;
		const root = document.createElement("div");
		root.className = "path-handle";
		const box = mountBox(
			{ ...ctx, current },
			{
				bounds: () => boundsOf(current()),
				move: (origin, dx, dy) => moveXY(origin, dx, dy, wired()),
				active: () => !editing,
				resize: (grip) => (origin, dx, dy, event) => resizedTurnedPolygon(origin, grip, dx, dy, wired(), event?.shiftKey),
			},
		);
		box.style.transformOrigin = "50% 50%";
		ctx.track(() => (box.style.transform = `rotate(${current().rotation ?? 0}deg)`));
		// The rotate dot: above the middle of the box's top edge, turned with it.
		const rotateAt = (fields) => {
			const b = boundsOf(fields);
			const centre = { x: b.left + b.width / 2, y: b.top + b.height / 2 };
			const out = turn({ x: 0, y: -b.height / 2 - ROTATE_GAP / ctx.scale() }, fields.rotation ?? 0);
			return { x: centre.x + out.x, y: centre.y + out.y };
		};
		const rotate = mountDots(
			{ ...ctx, current },
			{ dots: () => [{ key: "rotate", ...rotateAt(current()), fields: (origin, dx, dy) => turnedPolygon(origin, rotateAt(origin), dx, dy, wired()) }] },
		);
		root.append(box, rotate);
		const setEditing = (on) => {
			editing = on && !wired().includes("points");
			root.classList.toggle("editing", editing);
			if (editing && !editor) {
				editor = mountPointEditor(
					{ ...ctx, current },
					{
						kind: "poly",
						closed: true,
						get: () => parsePoints(String(current().points ?? "")),
						set: (points, live) => {
							const text = formatPoints(points);
							ctx.edit({ points: text, ...heldXY(current(), text, wired()) }, live);
						},
						toFrame: (p) => placer(current())(p),
						readOnly: () => wired().includes("points"),
						onExit: () => setEditing(false),
					},
				);
				root.append(editor);
			} else if (!editing && editor) {
				editor.api.destroy();
				editor = null;
			}
		};
		box.addEventListener("dblclick", (event) => (event.stopPropagation(), setEditing(!editing)));
		return root;
	},
});
