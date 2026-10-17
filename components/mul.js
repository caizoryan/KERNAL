export const id = "mul";
export const schema = { start: { kind: "number", default: 1 } };
export const inputs = { value: { kind: "number", collect: true }, start: { kind: "number" } };
export const outputs = {};
export const transform = (props, data) => ({ value: props.value.reduce((acc, value) => acc * value, props.start) });
