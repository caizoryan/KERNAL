// A number set by hand, offered to other nodes.

export const id = "number";

export const schema = {
	value: { kind: "number", default: 1 },
	key: { kind: "string", default: "value" },
};

export const inputs = { value: { kind: "number" } };

export const outputs = {
	value: { kind: "number" },
};

export const transform = (inputs, data) => ({ [data.key || "value"]: inputs.value });
