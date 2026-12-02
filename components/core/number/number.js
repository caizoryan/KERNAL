// Core number: a number other nodes read with =@node.value.
export const schema = { value: { kind: "number", default: 0 } };
export const width = 212;
export const outputs = { value: { kind: "number" } };
export const transform = (inputs, data) => ({ value: inputs.value ?? data.value });
