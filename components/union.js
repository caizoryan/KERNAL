import { offsetRings, unionRings } from "../core/polygon-ops.js";
import { IDENTITY, markBounds, mountBox, unionBounds } from "../core/handles.js";
import { markShapes } from "../core/mark-rings.js";

// Merges the shapes wired into it into one outline, drawn as a path mark where the shapes are: where
// shapes overlap or touch, their inside lines go. Paths, polygons, quads, rects (rounded too) and
// circles count, with group transforms baked into their points; curves and arcs are drawn as short
// straight pieces at most `precision` long. Each subpath of a path is a shape of its own, so a
// hole cut by a subpath fills in. Text, images and lines are left out.
//
// `padding` pushes the merged outline that many points outward (inward when negative), so an
// outline drawn around shapes keeps its distance as they grow or move; `paddingJoin` shapes the
// corners it makes: "miter" sharp, "round" or "bevel" (core/polygon-ops.js, `offsetRings`).

export const id = "union";
export const icon = "./icons/union.svg";

export const schema = {
	precision: { kind: "number", default: 1, min: 0.05 },
	padding: { kind: "number", default: 0 },
	paddingJoin: { kind: "choice", options: ["miter", "round", "bevel"], default: "miter" },
	strokeWeight: { kind: "number", default: 1, min: 0, group: "style" },
	stroke: { kind: "colour", default: "black", group: "style" },
	fill: { kind: "colour", default: null, group: "style" },
	lineCap: { kind: "choice", options: ["butt", "round", "square"], default: "butt", group: "style" },
	lineJoin: { kind: "choice", options: ["miter", "round", "bevel"], default: "miter", group: "style" },
};
// The input nodes dropped into this node's box are wired into (ADR 0032).
export const container = "marks";

export const inputs = {
	marks: { kind: "marks", collect: true },
	precision: { kind: "number" },
	padding: { kind: "number" },
	strokeWeight: { kind: "number" },
	fill: { kind: "colour" },
	stroke: { kind: "colour" },
};
// A level (ADR 0027): click the union, double-click into the shapes it merges, which stand where they are.
export const handles = "level";
export const outputs = { marks: { kind: "marks" } };

export function transform(inputs, data = {}) {
	const mark = {
		type: "path",
		d: outline(inputs.marks, inputs.precision, inputs.padding, data.paddingJoin),
		fill: inputs.fill,
		stroke: inputs.stroke,
		strokeWeight: inputs.strokeWeight,
		lineCap: data.lineCap,
		lineJoin: data.lineJoin,
	};
	return { marks: [mark], handle: { ...handle(mark), matrix: IDENTITY, bounds: unionBounds(inputs.marks.flat(Infinity).map(markBounds)) } };
}

// The merged outline, `padding` points out, as a `d` of straight subpaths ("" when nothing is wired).
export function outline(marks, precision, padding = 0, join = "miter") {
	const shapes = markShapes(marks, precision).flatMap((shape) => shape.rings);
	if (!shapes.length) return "";
	const toD = (ring) => `M${ring.map(([x, y]) => `${n(x)} ${n(y)}`).join("L")}Z`;
	// Offsetting needs Clipper, which merges as well; arcs of round corners stay within a tenth of
	// `precision` of the true circle.
	if (padding) return offsetRings(shapes, padding, { join, tolerance: (precision || 1) / 10 }).map(toD).join("");
	const merged = unionRings(shapes); // snapped to a grid first, so a frame of an animation doesn't fail (core/polygon-ops.js)
	// The clipping library winds holes opposite their outline, so SVG's nonzero rule keeps them open.
	return merged.flatMap((polygon) => polygon.map((ring) => toD(ring.slice(0, -1)))).join("");
}

const n = (value) => Math.round(value * 100) / 100;

const boundsOf = ({ marks, precision, padding }, join) => markBounds({ type: "path", d: outline(marks, precision, padding, join) });
const inside = (box, { x, y }) => !!box && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;

// The Handle (ADR 0008): a box over the outline, for picking the union in a Frame. The outline
// stands where its shapes are and has no size of its own, so the box neither moves nor resizes.
const handle = (mark) => ({
	hit: (at) => inside(markBounds(mark), at),
	mount(ctx) {
		const { inputs: current } = ctx;
		return mountBox(
			{ ...ctx, current },
			{
				bounds: () => {
					const box = boundsOf(current(), ctx.data?.()?.paddingJoin);
					return box ? { left: box.left, top: box.top, width: box.right - box.left, height: box.bottom - box.top } : { left: 0, top: 0, width: 0, height: 0 };
				},
				resize: () => () => ({}),
			},
		);
	},
});
