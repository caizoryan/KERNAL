import { loadDisplay } from "../core/display.js";

// Evaluation owns the relation; this component only declares its role and controls.
export const id = "create-variable";
export const icon = "./icons/create-variable.svg";
export const relation = "variable-writer";
export const schema = { name: { kind: "string", default: "" } };
export const inputs = { value: {} };
export const outputs = {};
// The Handles reaching it travel on with its `value` to whatever reads the Variable (ADR 0028).
export const handlesOutput = "value";
export const transform = ({ value }) => ({ value });
export const display = await loadDisplay(() => import("./preview/name-display.js"), "NameDisplay");
