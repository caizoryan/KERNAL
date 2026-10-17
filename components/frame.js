// A Frame: displays the marks it receives on the Board, at width × height points.

export const id = "frame";

export const display = "frame";

export const schema = {
	width: { kind: "number", default: 300, min: 1 },
	height: { kind: "number", default: 300, min: 1 },
};

export const inputs = {
	marks: { kind: "marks" },
};

export const outputs = {
	marks: { kind: "marks" },
};

export const transform = (inputs) => ({ marks: inputs.marks ?? [] });
