// A number set by hand, offered to other nodes.

export const id = "number";

export const schema = {
	value: { kind: "number", default: 1 },
};

export const inputs = {};

export const outputs = {
	value: { kind: "number" },
};

export const transform = (_inputs, data) => ({ value: data.value });
