import { loadDisplay } from "../../core/display.js";
import { boxHandle } from "../../core/handles.js";
// A rect mark: top-left corner (x, y), width × height points, its corners rounded by cornerRadius. Its Handle is a box (boxHandle).

export const id = "rect";
export const icon = "./rect.svg";

export const schema = {
	x: { kind: "number", default: 50 },
	y: { kind: "number", default: 50 },
	width: { kind: "number", default: 100, min: 0 },
	height: { kind: "number", default: 100, min: 0 },
	cornerRadius: { kind: "number", default: 0, min: 0 },
	strokeWeight: { kind: "number", default: 1, min: 0 },
	stroke: { kind: "colour", default: "black" },
	fill: { kind: "colour", default: null },
};

export const inputs = {
	x: { kind: "number" },
	y: { kind: "number" },
	width: { kind: "number" },
	height: { kind: "number" },
	cornerRadius: { kind: "number" },
	strokeWeight: { kind: "number" },
	fill: { kind: "colour" },
	stroke: { kind: "colour" },
};

export const outputs = {
	marks: { kind: "marks" },
	handle: { kind: "handle" },
};

export const transform = (inputs, data) => ({
	handle: boxHandle(inputs),
	marks: [
		{
			type: "rect",
			x: inputs.x,
			y: inputs.y,
			width: inputs.width,
			height: inputs.height,
			cornerRadius: inputs.cornerRadius,
			fill: inputs.fill,
			stroke: inputs.stroke,
			strokeWeight: inputs.strokeWeight,
		},
	],
});


export const display = await loadDisplay(() => import("./rect-display.js"), "RectPreviewDisplay");
