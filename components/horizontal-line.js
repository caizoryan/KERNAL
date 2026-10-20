export const id = "horizontal-line";
export const icon = "./icons/horizontal-line.svg";
export const schema = {
	x: { kind: "number", default: 0 },
	y: { kind: "number", default: 10 },
	length: { kind: "number", default: 100 },
	stroke: { kind: "colour", default: "black" },
	strokeWeight: { kind: "number", default: 5 },
};
export const inputs = {
	x: { kind: "number" },
	y: { kind: "number" },
	length: { kind: "number" },
	stroke: { kind: "colour" },
	strokeWeight: { kind: "number" },
};
export const outputs = { marks: { kind: "marks" } };
export const transform = (props) => ({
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
