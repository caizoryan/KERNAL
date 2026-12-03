// Invokes the named Function; the evaluator provides its dynamic ports and outputs.
export const icon = "./apply-function.svg";
export const relation = "function-call";
export const schema = { name: { kind: "string", default: "" } };
export const outputs = {};
export const handles = "pass";
export const transform = (inputs) => inputs;
