import { loadDisplay } from "../../core/display.js";
import { mountBox, moveXY, resizedCircle } from "../../core/handles.js";
// A circle mark. Any field can be fed by an edge; otherwise node data is used.

export const id = "circle";
export const icon = "./circle.svg";

export const schema = {
	x: { kind: "number", default: 100, group: "transform" },
	y: { kind: "number", default: 100, group: "transform" },
	radius: { kind: "number", default: 50, min: 0, group: "transform" },
	strokeWeight: { kind: "number", default: 1, min: 0, group: "style" },
	stroke: { kind: "colour", default: "black", group: "style" },
	fill: { kind: "colour", default: null, group: "style" },
};

export const inputs = {
	fill: { kind: "colour" },
	stroke: { kind: "colour" },
	x: { kind: "number" },
	y: { kind: "number" },
	radius: { kind: "number" },
	strokeWeight: { kind: "number" },
};

export const outputs = {
	marks: { kind: "marks" },
	handle: { kind: "handle" },
};

export const transform = (inputs) => ({
	handle: handle(inputs),
	marks: [
		{
			type: "circle",
			x: inputs.x,
			y: inputs.y,
			radius: Math.abs(inputs.radius),
			fill: inputs.fill,
			stroke: inputs.stroke,
			strokeWeight: inputs.strokeWeight,
		},
	],
});

// The Handle (ADR 0008; movable, ADR 0012): a closure a Frame mounts to edit this circle where it is drawn. It does
// nothing until mounted. `hit` tells the Frame whether a point (in the Frame's points) is on the
// circle; `mount` builds a bounding box that drags `x` and `y`; its edges and corners change `radius`.
// Live while dragging, one edit on release. A wired field is left alone.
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

export const display = await loadDisplay(() => import("./circle-display.js"), "CirclePreviewDisplay");
