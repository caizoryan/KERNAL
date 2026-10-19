// The old app's mul, kept for the migrated reference documents: `start` times every `value` delivered.
// New graphs use `mul`.
export const id = "keyed-mul";
export const schema = { start: { kind: "number", default: 1 } };
export const inputs = { value: { kind: "number", collect: true }, start: { kind: "number" } };
export const outputs = {};
export const transform = (props, data) => ({ value: props.value.reduce((acc, value) => acc * value, props.start) });
