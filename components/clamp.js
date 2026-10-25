// Clamp: the `value` held between `min` and `max`, as `value`. Bounds given the wrong way round are
// swapped, so the range is always the one between them.

export const id = "clamp";
export const icon = "./icons/clamp.svg";

export const schema = {
	value: { kind: "number", default: 0 },
	min: { kind: "number", default: 0 },
	max: { kind: "number", default: 1 },
};
export const inputs = { value: { kind: "number" }, min: { kind: "number" }, max: { kind: "number" } };
export const outputs = { value: { kind: "number" } };

export const transform = ({ value, min, max }) => ({ value: Math.min(Math.max(value, Math.min(min, max)), Math.max(min, max)) });
