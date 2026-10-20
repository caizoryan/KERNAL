// Multiplies: the `amount` typed on the node times every number wired into `value`, as `value`.
// With nothing wired in, it outputs the amount alone.

import { loadDisplay } from "../../core/display.js";

export const id = "mul";
export const icon = "./mul.svg";
export const display = await loadDisplay(() => import("../add/arithmetic-display.js"), "MulDisplay");

export const schema = { amount: { kind: "number", default: 1 } };
export const inputs = { value: { kind: "number", collect: true }, amount: { kind: "number" } };
export const outputs = { value: { kind: "number" } };

export const transform = (inputs) => ({ value: inputs.value.reduce((product, value) => product * value, inputs.amount) });
