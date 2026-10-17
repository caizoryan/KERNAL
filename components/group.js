// A group mark: the marks it receives, moved by (x, y), rotated (degrees) and scaled about
// that point. The transform applies to every child.

export const id = "group";

export const schema = {
	x: { kind: "number", default: 0 },
	y: { kind: "number", default: 0 },
	rotation: { kind: "number", default: 0 },
	scale: { kind: "number", default: 1 },
};

export const inputs = {
	marks: { kind: "marks", collect: true },
	draw: { kind: "drawing", collect: true },
	x: { kind: "number" },
	y: { kind: "number" },
	rotation: { kind: "number" },
	scale: { kind: "number" },
};

export const outputs = {
	draw: { kind: "drawing" },
	marks: { kind: "marks" },
};

export const transform = (inputs, data) => ({
	...("fold" in data && { draw: ["Group", inputs.draw] }),
	marks: [
		{
			type: "group",
			x: inputs.x,
			y: inputs.y,
			rotation: inputs.rotation,
			scale: inputs.scale,
			marks: inputs.marks.flat() ?? [],
		},
	],
});
