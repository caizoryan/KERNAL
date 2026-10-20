import { loadDisplay } from "../core/display.js";

// Evaluation owns the relation; this component only declares its role and controls.
// `args` names the function's arguments: each is an output here and an input on every call.
export const id = "create-function";
export const icon = "./icons/create-function.svg";
export const relation = "function-entry";
export const schema = { name: { kind: "string", default: "" }, args: { kind: "names", default: [] } };
export const inputs = {};
export const outputs = {};
export const transform = () => ({});
export const display = await loadDisplay(() => import("./preview/name-display.js"), "NameDisplay");
