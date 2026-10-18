import { loadDisplay } from "../core/display.js";
import { marksToCommands } from "../core/drawing.js";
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
	return { ...output, draw: commands[0] };
};

export const display = await loadDisplay(() => import("../app/displays/preview.js"), "CirclePreviewDisplay");
