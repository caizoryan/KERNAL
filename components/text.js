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

export const transform = (inputs, data) => ({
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
});
