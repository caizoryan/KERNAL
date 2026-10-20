// Repeats the marks it receives `count` times, each copy moved a further (stepX, stepY) from the
// last. The first copy stays where it is. Each copy is a group mark, so the marks inside keep
// their own coordinates.

export const id = "repeat";
export const icon = "./icons/repeat.svg";

export const schema = {
	count: { kind: "number", default: 3, min: 0, step: 1 },
	stepX: { kind: "number", default: 50 },
	stepY: { kind: "number", default: 0 },
};

export const inputs = {
	marks: { kind: "marks", collect: true },
	count: { kind: "number" },
	stepX: { kind: "number" },
	stepY: { kind: "number" },
};

export const outputs = {
	marks: { kind: "marks" },
};

export const transform = (inputs) => {
	const marks = inputs.marks.flat();
	const count = Math.max(0, Math.floor(inputs.count));
	return {
		marks: Array.from({ length: count }, (_, i) => ({ type: "group", x: i * inputs.stepX, y: i * inputs.stepY, rotation: 0, scale: 1, marks })),
	};
};
