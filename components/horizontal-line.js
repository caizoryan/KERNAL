import { marksToCommands } from "../core/drawing.js";
export const id = "horizontal-line";
export const schema = {
	x: { kind: "number", default: 0 },
	y: { kind: "number", default: 10 },
	length: { kind: "number", default: 100 },
	stroke: { kind: "string", default: "black" },
	strokeWeight: { kind: "number", default: 5 },
};
export const inputs = {
	x: { kind: "number" },
	y: { kind: "number" },
	length: { kind: "number" },
	stroke: { kind: "string" },
	strokeWeight: { kind: "number" },
};
export const outputs = { marks: { kind: "marks" } };
const graphicTransform = (props, data) => ({
	marks: [
		{
			type: "line",
			points: [
				{ x: props.x, y: props.y },
				{ x: props.x + props.length, y: props.y },
			],
			stroke: props.stroke,
			strokeWeight: props.strokeWeight,
		},
	],
});

export const transform = (inputs, data) => {
	const output = graphicTransform(inputs, data);
	const commands = marksToCommands(output.marks);
	return { ...output, draw: commands[0] };
};
