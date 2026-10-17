// A number set by dragging a slider between min and max, offered to other nodes.

export const id = "slider";

export const schema = {
	min: { kind: "number", default: 0 },
	max: { kind: "number", default: 1 },
	step: { kind: "number", default: 0.01, min: 0 },
	value: { kind: "slider", default: 0.5 },
};

export const inputs = { value: { kind: "number" } };

export const outputs = {
	value: { kind: "number" },
};

export const transform = (inputs) => ({ value: inputs.value });
