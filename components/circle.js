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
	x: { kind: "number" },
	y: { kind: "number" },
	radius: { kind: "number" },
	strokeWeight: { kind: "number" },
};

export const outputs = {
	marks: { kind: "marks" },
};

export const transform = (inputs, data) => ({
	marks: [
		{
			type: "circle",
			x: inputs.x,
			y: inputs.y,
			radius: Math.abs(inputs.radius),
			fill: data.fill,
			stroke: data.stroke,
			strokeWeight: inputs.strokeWeight,
		},
	],
});
