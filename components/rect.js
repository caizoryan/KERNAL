import { loadDisplay } from "../core/display.js";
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
};

export const transform = (inputs, data) => ({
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

export const display = await loadDisplay(() => import("../app/displays/preview.js"), "RectPreviewDisplay");
