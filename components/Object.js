export const id = "Object";
export const schema = { key: { kind: "string", default: "x" }, value: { kind: "any", default: 0 } };
export const inputs = { key: { kind: "string" }, value: { kind: "any" } };
export const outputs = {};
export const transform = (props, data) => ({ [props.key]: props.value });
