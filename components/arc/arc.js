import { loadDisplay } from "../../core/display.js";
import { mountBox, moveXY, resizedCircle } from "../../core/handles.js";
import { arcPath } from "./arc-geometry.js";
// An arc mark: part of a circle `radius` points round (x, y), from `start` to `end` degrees (0 is
// to the right, going clockwise as y runs down the page; end past start by 360 or more is the whole
// circle). `close` says how its ends meet: open (just the curve), chord (a straight line across) or
// pie (two lines in to the centre). It is drawn as a path, so it also gives its `d` (about the
// centre) for anything that takes one, and a ribbon or other shape-reader can stand on it.

export const id = "arc";
export const icon = "./arc.svg";
export const display = await loadDisplay(() => import("./arc-display.js"), "ArcDisplay");

export const schema = {
	radius: { kind: "number", default: 100, min: 0 },
	start: { kind: "number", default: 180 },
	end: { kind: "number", default: 360 },
	close: { kind: "choice", options: ["open", "chord", "pie"], default: "open" },
	x: { kind: "number", default: 150, group: "transform" },
	y: { kind: "number", default: 150, group: "transform" },
	strokeWeight: { kind: "number", default: 1, min: 0, group: "style" },
	stroke: { kind: "colour", default: "black", group: "style" },
	fill: { kind: "colour", default: null, group: "style" },
	lineCap: { kind: "choice", options: ["butt", "round", "square"], default: "butt", group: "style" },
	lineJoin: { kind: "choice", options: ["miter", "round", "bevel"], default: "miter", group: "style" },
};

export const inputs = {
	radius: { kind: "number" },
	start: { kind: "number" },
	end: { kind: "number" },
	x: { kind: "number" },
	y: { kind: "number" },
	strokeWeight: { kind: "number" },
	stroke: { kind: "colour" },
	fill: { kind: "colour" },
};

export const outputs = {
	marks: { kind: "marks" },
	d: { kind: "string" },
};

export const transform = (inputs, data) => {
	const d = arcPath(inputs.radius, inputs.start, inputs.end, data.close);
	const mark = {
		type: "path",
		d,
		x: inputs.x,
		y: inputs.y,
		fill: inputs.fill,
		stroke: inputs.stroke,
		strokeWeight: inputs.strokeWeight,
		lineCap: data.lineCap,
		lineJoin: data.lineJoin,
	};
	return { marks: d ? [mark] : [], d, handle: handle(inputs) };
};

// The Handle (ADR 0008; movable, ADR 0012): the box round the arc's whole circle, as circle's —
// dragging moves `x`/`y`, its edges and corners change `radius`. Wired fields are left alone.
const handle = (inputs) => ({
	hit: ({ x, y }) => Math.hypot(x - inputs.x, y - inputs.y) <= Math.abs(inputs.radius),
	move: moveXY,
	mount(ctx) {
		const { inputs: current, wired } = ctx;
		return mountBox(
			{ ...ctx, current },
			{
				bounds: () => {
					const { x, y, radius } = current();
					const r = Math.abs(radius);
					return { left: x - r, top: y - r, width: 2 * r, height: 2 * r };
				},
				move: (origin, dx, dy) => moveXY(origin, dx, dy, wired()),
				resize: (grip) => (origin, dx, dy) => resizedCircle(origin, grip, dx, dy, wired()),
			},
		);
	},
});
