export const id = "ObjectGet";
export const schema = { key: { kind: "string", default: "" } };
export const inputs = "ANY";
export const outputs = { value: { kind: "any" } };
export const transform = (inputs, data) => ({ value: inputs[data.key] });
