// A line mark: a polyline through its points. Fed points draw through all of them;
// otherwise a single segment from (x1, y1) to (x2, y2).

export const id = "line";

export const schema = {
	x1: { kind: "number", default: 50 },
	y1: { kind: "number", default: 50 },
	x2: { kind: "number", default: 250 },
	y2: { kind: "number", default: 250 },
	strokeWeight: { kind: "number", default: 1, min: 0 },
	stroke: { kind: "colour", default: "black" },
	points: { kind: "points", default: null },
};

export const inputs = {
	points: { kind: "points" },
	strokeWeight: { kind: "number" },
};

export const outputs = {
	marks: { kind: "marks" },
};

export const transform = (inputs, data) => ({
	marks: [
		{
			type: "line",
			points: inputs.points ?? [
				{ x: data.x1, y: data.y1 },
				{ x: data.x2, y: data.y2 },
			],
			stroke: data.stroke,
			strokeWeight: inputs.strokeWeight,
		},
	],
});
