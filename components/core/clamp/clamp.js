// Clamp: the `value` held between `min` and `max`, as `value`. Bounds given the wrong way round are
// swapped, so the range is always the one between them.

import { inputsOf } from "@lp/sdk/schema.js";
export const icon = "./clamp.svg";

export const schema = {
	value: { kind: "number", default: 0 },
	min: { kind: "number", default: 0 },
	max: { kind: "number", default: 1 },
};
export const inputs = inputsOf(schema);
export const outputs = { value: { kind: "number" } };

export const transform = (inputs, data) => {
	const { value, min, max } = { ...data, ...inputs };
	return { value: Math.min(Math.max(value, Math.min(min, max)), Math.max(min, max)) };
};
