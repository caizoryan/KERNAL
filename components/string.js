export const id = "string";
export const icon = "./icons/string.svg";
export const schema = { value: { kind: "string", default: "" } };
export const inputs = { value: { kind: "string" } };
export const outputs = { value: { kind: "string" } };
export const transform = (inputs) => ({
	value: inputs.value,
	handle: {
		editOutput: (output, value) => output === "value" && typeof value === "string" ? { input: "value", value } : null,
	},
});
