export const id = "string";
export const schema = { value: { kind: "string", default: "" }, key: { kind: "string", default: "value" } };
export const inputs = { value: { kind: "string" } };
export const outputs = {};
export const transform = (props, data) => ({ [data.key || "value"]: props.value });
