import polygonClipping from "../vendor/polygon-clipping/polygon-clipping.js";
import { markBounds, mountBox, moveXY } from "../core/handles.js";
import { markShapes } from "../core/mark-rings.js";

// Merges the shapes wired into it into one outline, drawn as a path mark moved by (x, y): where
// shapes overlap or touch, their inside lines go. Paths, polygons, quads, rects (rounded too) and
// circles count, with group transforms baked into their points; curves and arcs are drawn as short
// straight pieces at most `precision` long. Each subpath of a path is a shape of its own, so a
// hole cut by a subpath fills in. Text, images and lines are left out.

export const id = "union";
export const icon = "./icons/union.svg";

export const schema = {
	precision: { kind: "number", default: 1, min: 0.05 },
	x: { kind: "number", default: 0, group: "transform" },
	y: { kind: "number", default: 0, group: "transform" },
	strokeWeight: { kind: "number", default: 1, min: 0, group: "style" },
	stroke: { kind: "colour", default: "black", group: "style" },
	fill: { kind: "colour", default: null, group: "style" },
	lineCap: { kind: "choice", options: ["butt", "round", "square"], default: "butt", group: "style" },
	lineJoin: { kind: "choice", options: ["miter", "round", "bevel"], default: "miter", group: "style" },
};
export const inputs = {
	marks: { kind: "marks", collect: true },
	precision: { kind: "number" },
	x: { kind: "number" },
	y: { kind: "number" },
	strokeWeight: { kind: "number" },
	fill: { kind: "colour" },
	stroke: { kind: "colour" },
};
export const outputs = { marks: { kind: "marks" }, handle: { kind: "handle" } };

export function transform(inputs, data = {}) {
	const mark = {
		type: "path",
		d: outline(inputs.marks, inputs.precision),
		x: inputs.x,
		y: inputs.y,
		fill: inputs.fill,
		stroke: inputs.stroke,
		strokeWeight: inputs.strokeWeight,
		lineCap: data.lineCap,
		lineJoin: data.lineJoin,
	};
	return { marks: [mark], handle: handle(mark) };
}

// The merged outline as a `d` of straight subpaths ("" when nothing is wired).
export function outline(marks, precision) {
	const shapes = markShapes(marks, precision).flatMap((shape) => shape.rings);
	if (!shapes.length) return "";
	const merged = polygonClipping.union(...shapes.map((ring) => [ring]));
	// The clipping library winds holes opposite their outline, so SVG's nonzero rule keeps them open.
	return merged.flatMap((polygon) => polygon.map((ring) => `M${ring.slice(0, -1).map(([x, y]) => `${n(x)} ${n(y)}`).join("L")}Z`)).join("");
}

const n = (value) => Math.round(value * 100) / 100;

const boundsOf = ({ marks, precision, x, y }) => markBounds({ type: "path", d: outline(marks, precision), x, y });
const inside = (box, { x, y }) => !!box && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;

// The Handle (ADR 0008; movable, ADR 0012): a box over the outline that moves `x`/`y`. The outline has no size of
// its own to resize, so its grips do nothing. Wired fields are left alone.
const handle = (mark) => ({
	hit: (at) => inside(markBounds(mark), at),
	move: moveXY,
	mount(ctx) {
		const { inputs: current, wired } = ctx;
		return mountBox(
			{ ...ctx, current },
			{
				bounds: () => {
					const box = boundsOf(current());
					return box ? { left: box.left, top: box.top, width: box.right - box.left, height: box.bottom - box.top } : { left: 0, top: 0, width: 0, height: 0 };
				},
				move: (origin, dx, dy) => moveXY(origin, dx, dy, wired()),
				resize: () => () => ({}),
			},
		);
	},
});
