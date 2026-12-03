// Adds: the `amount` typed on the node plus every number wired into `value`, as `value`.
// With nothing wired in, it outputs the amount alone.


import { inputsOf } from "@lp/sdk/schema.js";
export const icon = "./add.svg";

export const schema = { amount: { kind: "number", default: 0 } };
export const inputs = inputsOf(schema, { value: { kind: "number", collect: true } });
export const outputs = { value: { kind: "number" } };

export const transform = (inputs, data = {}) => ({ value: (inputs.value ?? []).reduce((sum, value) => sum + value, (inputs.amount ?? data.amount)) });
