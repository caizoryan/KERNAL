// Case: the `text` in another case, as `text`: "upper", "lower", "title" (each word's first letter
// raised) or "sentence" (the first letter of each sentence raised, the rest lowered).

import { inputsOf } from "@lp/sdk/schema.js";
export const icon = "./case.svg";

export const schema = {
	text: { kind: "string", default: "" },
	to: { input: false, kind: "choice", options: ["upper", "lower", "title", "sentence"], default: "upper" },
};
export const inputs = inputsOf(schema);
export const outputs = { text: { kind: "string" } };

export const transform = (inputs, data = {}) => {
	const { text } = { ...data, ...inputs };
	const source = String(text ?? "");
	if (data.to === "lower") return { text: source.toLowerCase() };
	if (data.to === "title") return { text: source.replace(/(^|[^\p{L}\p{N}'’])(\p{L})/gu, (_, before, letter) => before + letter.toUpperCase()) };
	if (data.to === "sentence") return { text: source.toLowerCase().replace(/(^\s*|[.!?]\s+)(\p{L})/gu, (_, before, letter) => before + letter.toUpperCase()) };
	return { text: source.toUpperCase() };
};
