// Core repeat.
// Repeats the marks it receives `count` times, each copy moved a further (stepX, stepY) from the
// last, turned a further `rotation` degrees and scaled a further `scale` times (so the nth copy is
// scale^n) about the point (originX, originY) in the marks' own coordinates. The first copy stays as it is. Each copy is a group mark, so the marks
// inside keep their own coordinates.

export const icon = "./repeat.svg";

export const schema = {
	count: { kind: "number", default: 3, min: 0, step: 1 },
	stepX: { kind: "number", default: 50 },
	stepY: { kind: "number", default: 0 },
	rotation: { kind: "number", default: 0 },
	scale: { kind: "number", default: 1, step: 0.05 },
	originX: { kind: "number", default: 0 },
	originY: { kind: "number", default: 0 },
};

export const inputs = {
	marks: { kind: "marks", collect: true },
	count: { kind: "number" },
	stepX: { kind: "number" },
	stepY: { kind: "number" },
	rotation: { kind: "number" },
	scale: { kind: "number" },
	originX: { kind: "number" },
	originY: { kind: "number" },
};

export const outputs = {
	marks: { kind: "marks" },
};

const render = (inputs) => {
	const marks = (inputs.marks ?? []).flat(Infinity);
	const count = Math.min(4096, Math.max(0, Math.floor(inputs.count)));
	const { stepX, stepY, rotation = 0, scale = 1, originX = 0, originY = 0 } = inputs;
	return {
		marks: marks.length ? Array.from({ length: count }, (_, i) => ({ type: "group", x: i * stepX, y: i * stepY, rotation: i * rotation, scale: scale ** i, originX, originY, marks })) : [],
	};
};

export const transform = (inputs, data, ctx) => render({ ...data, ...inputs }, data, ctx);
