// A point set by dragging on a square pad; x and y each range between min and max, and are
// offered to other nodes as two numbers.

export const id = "slide2D";

export const schema = {
	min: { kind: "number", default: 0 },
	max: { kind: "number", default: 1 },
	point: { kind: "point", default: { x: 0.5, y: 0.5 } },
};

export const inputs = {};

export const outputs = {
	x: { kind: "number" },
	y: { kind: "number" },
};

export const transform = (_inputs, data) => ({ x: data.point.x, y: data.point.y });
