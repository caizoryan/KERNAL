import { loadDisplay } from "../core/display.js";
import { mountBox, movedFields, resizedRect } from "../core/handles.js";
// A rect mark: top-left corner (x, y), width × height points.

export const id = "rect";

export const schema = {
	x: { kind: "number", default: 50 },
	y: { kind: "number", default: 50 },
	width: { kind: "number", default: 100, min: 0 },
	height: { kind: "number", default: 100, min: 0 },
	strokeWeight: { kind: "number", default: 1, min: 0 },
	stroke: { kind: "colour", default: "black" },
	fill: { kind: "colour", default: null },
};

export const inputs = {
	x: { kind: "number" },
	y: { kind: "number" },
	width: { kind: "number" },
	height: { kind: "number" },
	strokeWeight: { kind: "number" },
	fill: { kind: "colour" },
	stroke: { kind: "colour" },
};

export const outputs = {
	draw: { kind: "drawing" },
	marks: { kind: "marks" },
	handle: { kind: "handle" },
};

export const transform = (inputs, data) => ({
	handle: handle(inputs),
	draw: ["Rect", { ...inputs }],
	marks: [
		{
			type: "rect",
			x: inputs.x,
			y: inputs.y,
			width: inputs.width,
			height: inputs.height,
			fill: inputs.fill,
			stroke: inputs.stroke,
			strokeWeight: inputs.strokeWeight,
		},
	],
});

// The Handle (ADR 0008): a box over the rect that moves `x`/`y` and, from its edges and corners,
// resizes `width`/`height`. Wired fields are left alone.
const handle = (inputs) => ({
	hit: ({ x, y }) => x >= inputs.x && x <= inputs.x + inputs.width && y >= inputs.y && y <= inputs.y + inputs.height,
	mount(ctx) {
		const { inputs: current, wired } = ctx;
		return mountBox(
			{ ...ctx, current },
			{
				bounds: () => {
					const { x, y, width, height } = current();
					return { left: x, top: y, width, height };
				},
				move: (origin, dx, dy) => movedFields(origin, dx, dy, wired(), ["x", "y"]),
				resize: (grip) => (origin, dx, dy) => resizedRect(origin, grip, dx, dy, wired()),
			},
		);
	},
});

export const display = await loadDisplay(() => import("../app/displays/preview.js"), "RectPreviewDisplay");
