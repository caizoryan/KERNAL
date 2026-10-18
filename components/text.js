import { loadDisplay } from "../core/display.js";
import { marksToCommands } from "../core/drawing.js";
// A text mark: text wrapped inside the box at (x, y), width × height points.
// The first line's top sits at y; lines are `leading` points apart.

export const id = "text";

export const schema = {
	text: { kind: "string", default: "text" },
	x: { kind: "number", default: 50 },
	y: { kind: "number", default: 50 },
	width: { kind: "number", default: 100, min: 0 },
	height: { kind: "number", default: 100, min: 0 },
	fontSize: { kind: "number", default: 12, min: 0 },
	leading: { kind: "number", default: null, min: 0 },
	fontFamily: { kind: "string", default: "sans-serif" },
	fill: { kind: "colour", default: "black" },
};

export const inputs = {
	fontFamily: { kind: "string" },
	fill: { kind: "colour" },
	text: { kind: "string" },
	x: { kind: "number" },
	y: { kind: "number" },
	width: { kind: "number" },
	height: { kind: "number" },
	fontSize: { kind: "number" },
};

export const outputs = {
	marks: { kind: "marks" },
};

const graphicTransform = (inputs, data) => {
	if ("boundingBox" in data || "fontWeight" in data)
		return {
			marks: [
				{
					type: "text",
					...inputs,
					boundingBox: data.boundingBox ?? 0,
					fontWeight: data.fontWeight ?? 300,
					fontFamily: inputs.fontFamily,
					fill: inputs.fill,
				},
			],
		};
	return {
		marks: [
			{
				type: "text",
				x: inputs.x,
				y: inputs.y,
				width: inputs.width,
				height: inputs.height,
				text: String(inputs.text ?? ""),
				fontSize: inputs.fontSize,
				leading: data.leading ?? inputs.fontSize,
				fontFamily: data.fontFamily,
				fill: data.fill,
			},
		],
	};
};

export const transform = (inputs, data) => {
	const output = graphicTransform(inputs, data);
	const commands = marksToCommands(output.marks);
	return { ...output, draw: commands[0] };
};

export const display = await loadDisplay(() => import("../app/displays/preview.js"), "TextPreviewDisplay");
