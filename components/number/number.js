// A number set by hand, offered to other nodes.

import { loadDisplay } from "../../core/display.js";
export const id = "number";
export const icon = "../icons/number.svg";
export const display = await loadDisplay(() => import("./number-display.js"), "NumberDisplay");

export const schema = {
	value: { kind: "number", default: 1 },
};

export const inputs = { value: { kind: "number" } };

export const outputs = {
	value: { kind: "number" },
};

export const transform = (inputs) => ({
	value: inputs.value,
	handle: {
		editOutput: (output, value) => output === "value" && Number.isFinite(value) ? { input: "value", value } : null,
	},
});
