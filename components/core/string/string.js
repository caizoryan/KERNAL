// A string Value with an editable output for downstream Controls.
import { inputsOf } from "@lp/sdk/schema.js";

export const icon = "./string.svg";
export const schema = { value: { kind: "string", default: "" } };
export const inputs = inputsOf(schema);
export const outputs = { value: { kind: "string" } };
export const transform = (inputs, data) => ({ value: inputs.value ?? data.value });
export const editOutput = (output, value) => output === "value" && typeof value === "string" ? { input: "value", value } : null;
