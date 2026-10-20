// Evaluation owns the relation; this component only declares its role and controls.
export const id = "create-variable";
export const icon = "./icons/create-variable.svg";
export const relation = "variable-writer";
export const schema = { name: { kind: "string", default: "" } };
export const inputs = "ANY";
export const outputs = {};
export const transform = (inputs) => inputs;
