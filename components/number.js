// A number set by hand, offered to other nodes.

export const id = "number";
export const icon = "./icons/number.svg";

export const schema = {
	value: { kind: "number", default: 1 },
};

export const inputs = { value: { kind: "number" } };

export const outputs = {
	value: { kind: "number" },
};

export const transform = (inputs) => ({ value: inputs.value });
