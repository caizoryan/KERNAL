// Defines a Function's name and argument outputs; evaluation supplies the arguments.
export const icon = "./create-function.svg";
export const relation = "function-entry";
export const schema = { name: { kind: "string", default: "" }, args: { kind: "names", default: [] }, return: { kind: "string", default: "" } };
export const inputs = {};
export const outputs = {};
export const outputPorts = (data) => Object.fromEntries((Array.isArray(data.args) ? data.args : []).map((name) => [name, {}]));
export const transform = () => ({});
