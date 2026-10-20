// Adds: the `amount` typed on the node plus every number wired into `value`, as `value`.
// With nothing wired in, it outputs the amount alone.

import { loadDisplay } from "../../core/display.js";

export const id = "add";
export const icon = "./add.svg";
export const display = await loadDisplay(() => import("./arithmetic-display.js"), "AddDisplay");

export const schema = { amount: { kind: "number", default: 0 } };
export const inputs = { value: { kind: "number", collect: true }, amount: { kind: "number" } };
export const outputs = { value: { kind: "number" } };

export const transform = (inputs) => ({ value: inputs.value.reduce((sum, value) => sum + value, inputs.amount) });
