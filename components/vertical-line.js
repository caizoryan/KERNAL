export const id = "vertical-line";
export const icon = "./icons/vertical-line.svg";
export const schema = {
	...Object.fromEntries(Object.entries({ x: 0, y: 10, length: 100, strokeWeight: 5 }).map(([k, v]) => [k, { kind: "number", default: v }])),
	stroke: { kind: "colour", default: "black", group: "style" },
};
export const inputs = Object.fromEntries(Object.entries(schema).map(([k, v]) => [k, { kind: v.kind }]));
export const outputs = { marks: { kind: "marks" } };
export const transform = (p) => {
	return {
		marks: [
		{
			type: "line",
			points: [
				{ x: p.x, y: p.y },
				{ x: p.x, y: p.y + p.length },
			],
			stroke: p.stroke,
			strokeWeight: p.strokeWeight,
		},
	],
	};
};
