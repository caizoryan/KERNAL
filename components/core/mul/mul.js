// Multiplies: the `amount` typed on the node times every number wired into `value`, as `value`.
// With nothing wired in, it outputs the amount alone.


import { inputsOf } from "@lp/sdk/schema.js";
export const icon = "./mul.svg";

export const schema = { amount: { kind: "number", default: 1 } };
export const inputs = inputsOf(schema, { value: { kind: "number", collect: true } });
export const outputs = { value: { kind: "number" } };

export const transform = (inputs, data = {}) => ({ value: (inputs.value ?? []).reduce((product, value) => product * value, (inputs.amount ?? data.amount)) });
