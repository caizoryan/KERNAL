import { loadDisplay } from "../core/display.js";

// Evaluation owns the relation; this component only declares its role and controls.
// Its inputs are the arguments its function's create-function declares (see `functionPorts`).
export const id = "apply-function";
export const icon = "./icons/apply-function.svg";
export const relation = "function-call";
export const schema = { name: { kind: "string", default: "" } };
export const inputs = "ANY";
export const outputs = {};
export const transform = (inputs) => inputs;
export const display = await loadDisplay(() => import("./preview/name-display.js"), "NameDisplay");
