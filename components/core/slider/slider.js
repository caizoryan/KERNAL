// Core slider offers a number controlled by its bounds and editable through a Value Handle.

import { clamp, numberLens } from "@lp/sdk/lens.js";
import { inputsOf } from "@lp/sdk/schema.js";

export const icon = "./slider.svg";
export const schema = {
	min: { kind: "number", default: 0 },
	max: { kind: "number", default: 1 },
	step: { kind: "number", default: 0.01, min: 0, input: false },
	value: { kind: "slider", default: 0.5, input: { kind: "number" } },
};
export const inputs = inputsOf(schema);
export const outputs = { value: { kind: "number" } };
export const transform = (inputs, data) => ({ value: inputs.value ?? data.value });
export function editOutput(output, target, { inputs, data, wired }) {
	const edit = numberLens(output, target);
	if (!edit || wired?.includes("value")) return edit;
	const { min, max } = { ...data, ...inputs };
	return { ...edit, value: clamp(target, min, max) };
}
