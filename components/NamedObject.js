export const id = "NamedObject";
export const schema = { key: { kind: "string", default: "" } };
export const inputs = "ANY";
export const outputs = {};
export const transform = (inputs) => (inputs.key ? { [inputs.key]: { ...inputs } } : {});
