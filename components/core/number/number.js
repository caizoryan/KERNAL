// Core number supplies a value and lets a Frame edit that value through a wire.

import { numberLens } from "@lp/sdk/lens.js";
import { inputsOf } from "@lp/sdk/schema.js";

export const icon = "./number.svg";
export const schema = { value: { kind: "number", default: 0 } };
export const inputs = inputsOf(schema);
export const width = 212;
export const outputs = { value: { kind: "number" } };
export const transform = (inputs, data) => ({ value: inputs.value ?? data.value });
export const editOutput = numberLens;

export const displayHeight = 34;
export function display({ outputs, track, edit, wired }) {
	const input = document.createElement("input");
	input.className = "node-number-preview";
	input.type = "number";
	input.ariaLabel = "Number value";
	input.addEventListener("change", () => Number.isFinite(input.valueAsNumber) && edit({ value: input.valueAsNumber }, "edit number"));
	track(() => {
		input.value = outputs().value ?? "";
		input.disabled = wired().includes("value");
	});
	return input;
}
