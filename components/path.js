import { markBounds, mountBox, movedFields } from "../core/handles.js";
// A path mark: an SVG path `d` (any of M L H V C S Q T A Z, absolute or relative), drawn moved by
// (x, y). It fills, strokes, or both: arcs, curves and stepped outlines that circles, rects and
// polygons cannot make.

export const id = "path";
export const icon = "./icons/path.svg";

export const schema = {
	d: { kind: "string", default: "M0 100 A100 100 0 0 1 100 0 L100 100 Z" },
	x: { kind: "number", default: 50 },
	y: { kind: "number", default: 50 },
	strokeWeight: { kind: "number", default: 1, min: 0 },
	stroke: { kind: "colour", default: "black" },
	fill: { kind: "colour", default: null },
	lineCap: { kind: "choice", options: ["butt", "round", "square"], default: "butt" },
	lineJoin: { kind: "choice", options: ["miter", "round", "bevel"], default: "miter" },
};

export const inputs = {
	d: { kind: "string" },
	x: { kind: "number" },
	y: { kind: "number" },
	strokeWeight: { kind: "number" },
	fill: { kind: "colour" },
	stroke: { kind: "colour" },
};

export const outputs = {
	marks: { kind: "marks" },
	handle: { kind: "handle" },
};

export const transform = (inputs, data) => {
	const mark = {
		type: "path",
		d: String(inputs.d ?? ""),
		x: inputs.x,
		y: inputs.y,
		fill: inputs.fill,
		stroke: inputs.stroke,
		strokeWeight: inputs.strokeWeight,
		lineCap: data.lineCap,
		lineJoin: data.lineJoin,
	};
	return { marks: [mark], handle: handle(mark) };
};

// The Handle (ADR 0008): a box over the path's points (endpoints and control points) that moves
// `x`/`y`. A path has no single size to resize, so its grips do nothing. Wired fields are left alone.
const handle = (mark) => ({
	hit: ({ x, y }) => {
		const box = markBounds(mark);
		return !!box && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
	},
	mount(ctx) {
		const { inputs: current, wired } = ctx;
		return mountBox(
			{ ...ctx, current },
			{
				bounds: () => {
					const box = markBounds({ type: "path", ...current() });
					return box ? { left: box.left, top: box.top, width: box.right - box.left, height: box.bottom - box.top } : { left: 0, top: 0, width: 0, height: 0 };
				},
				move: (origin, dx, dy) => movedFields(origin, dx, dy, wired(), ["x", "y"]),
				resize: () => () => ({}),
			},
		);
	},
});
