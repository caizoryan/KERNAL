// A number set by dragging a slider between min and max, offered to other nodes.

import { loadDisplay } from "../../core/display.js";
export const id = "slider";
export const icon = "./slider.svg";
export const display = await loadDisplay(() => import("./slider-display.js"), "SliderDisplay");

export const schema = {
	min: { kind: "number", default: 0 },
	max: { kind: "number", default: 1 },
	step: { kind: "number", default: 0.01, min: 0 },
	value: { kind: "slider", default: 0.5 },
};

export const inputs = { value: { kind: "number" } };

export const outputs = {
	value: { kind: "number" },
};

export const transform = (inputs, data, { wired = [] } = {}) => ({
	value: inputs.value,
	handle: {
		editOutput(output, value) {
			if (output !== "value" || !Number.isFinite(value)) return null;
			if (!wired.includes("value") && value !== inputs.value) {
				const min = Number(data?.min ?? schema.min.default), max = Number(data?.max ?? schema.max.default);
				value = Math.min(Math.max(min, max), Math.max(Math.min(min, max), value));
			}
			return { input: "value", value };
		},
	},
});

// Arrow keys on a selected slider: its value moved `steps` steps (→ ↑ up, ← ↓ down, ⇧ ten at a
// time), held within min..max and rounded to the step. A step of 0 or "any" is a hundredth of the
// range. Nothing while `value` is wired, since the wire decides it.
export function arrowStep(data, steps, wired = []) {
	if (wired.includes("value")) return null;
	const min = Number(data.min ?? 0), max = Number(data.max ?? 1);
	const [low, high] = [Math.min(min, max), Math.max(min, max)];
	const step = Number(data.step) > 0 ? Number(data.step) : (high - low) / 100;
	if (!(step > 0)) return null;
	const decimals = Math.min(10, (String(step).split(".")[1] ?? "").length);
	const next = Math.min(high, Math.max(low, Number(data.value ?? low) + steps * step));
	return { value: Number(next.toFixed(decimals || 10)) };
}
