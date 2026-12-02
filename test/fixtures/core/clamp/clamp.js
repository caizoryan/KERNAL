// Fixture Core component: clamps `value` between `min` and `max`.
export const schema = { min: { kind: "number", default: 0 }, max: { kind: "number", default: 1 } };
export const inputs = { value: { kind: "number" } };
export const outputs = { value: { kind: "number" } };
export const transform = ({ value, min, max }) => ({ value: Math.min(max, Math.max(min, value)) });
