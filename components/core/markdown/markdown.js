// Core markdown supplies its source text and accepts edits through a Value Handle.

export const icon = "./markdown.svg";
export const schema = { text: { kind: "string", default: "", multiline: true, input: false } };
export const inputs = {};
export const outputs = { text: { kind: "string" } };
export const transform = (_inputs, data) => ({ text: data.text });
export const editOutput = (output, value) => output === "text" && typeof value === "string" ? { input: "text", value } : null;
