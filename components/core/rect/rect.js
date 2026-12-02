// Core rect: one rect mark from its x, y, width, height and style. Each field is data or a wired input.
export const schema = {
	x: { kind: "number", default: 50 },
	y: { kind: "number", default: 50 },
	width: { kind: "number", default: 100, min: 0 },
	height: { kind: "number", default: 100, min: 0 },
	cornerRadius: { kind: "number", default: 0, min: 0 },
	fill: { kind: "colour", default: "#d46883" },
	stroke: { kind: "colour", default: null },
	strokeWeight: { kind: "number", default: 1, min: 0 },
};
export const outputs = { marks: { kind: "marks" } };
export const transform = (inputs, data) => {
	const { x, y, width, height, cornerRadius, fill, stroke, strokeWeight } = { ...data, ...inputs };
	return { marks: [{ type: "rect", x, y, width, height, cornerRadius, fill, stroke, strokeWeight }] };
};
