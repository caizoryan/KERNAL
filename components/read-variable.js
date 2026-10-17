// Evaluation owns the relation; this component only declares its role and controls.
export const id = "read-variable";
export const relation = "variable-reader";
export const schema = { name: { kind: "string", default: "" } };
export const inputs = "ANY";
export const outputs = {};
export const transform = (inputs) => inputs;
