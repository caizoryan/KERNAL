import { loadDisplay } from "../../core/display.js";
import { marksToCommands } from "../../core/drawing.js";
import { mountBox, movedFields, resizedCircle } from "../../core/handles.js";
// A circle mark. Any field can be fed by an edge; otherwise node data is used.

export const id = "circle";

export const schema = {
	x: { kind: "number", default: 100 },
	y: { kind: "number", default: 100 },
	radius: { kind: "number", default: 50, min: 0 },
	strokeWeight: { kind: "number", default: 1, min: 0 },
	stroke: { kind: "colour", default: "black" },
	fill: { kind: "colour", default: null },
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

const graphicTransform = (inputs, data) => ({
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

export const transform = (inputs, data) => {
	const output = graphicTransform(inputs, data);
	const commands = marksToCommands(output.marks);
	return { ...output, draw: commands[0], handle: handle(inputs) };
};

// The Handle (ADR 0008): a closure a Frame mounts to edit this circle where it is drawn. It does
// nothing until mounted. `hit` tells the Frame whether a point (in the Frame's points) is on the
// circle; `mount` builds a bounding box that drags `x` and `y`; its edges and corners change `radius`.
// Live while dragging, one edit on release. A wired field is left alone.
const handle = (inputs) => ({
	hit: ({ x, y }) => Math.hypot(x - inputs.x, y - inputs.y) <= Math.abs(inputs.radius),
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
				move: (origin, dx, dy) => movedFields(origin, dx, dy, wired(), ["x", "y"]),
				resize: (grip) => (origin, dx, dy) => resizedCircle(origin, grip, dx, dy, wired()),
			},
		);
	},
});

export const display = await loadDisplay(() => import("./circle-display.js"), "CirclePreviewDisplay");
