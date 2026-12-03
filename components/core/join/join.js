// Join: the list wired into `parts` put together into one `text`, `separator` between each two
// ("\n" and "\t" typed in are a newline and a tab), and how many parts went in, `count`. Parts
// that are not strings are written as text (numbers as they are, others as JSON); null is left out.

import { inputsOf } from "@lp/sdk/schema.js";
import { unescapeText } from "@lp/sdk/text-fields.js";

export const icon = "./join.svg";

export const schema = {
	parts: { kind: "array", default: [] },
	separator: { kind: "string", default: ", " },
};
export const inputs = inputsOf(schema);
export const outputs = { text: { kind: "string" }, count: { kind: "number" } };

const asText = (value) => (typeof value === "string" ? value : typeof value === "number" || typeof value === "boolean" ? String(value) : JSON.stringify(value));

export const transform = (inputs, data) => {
	const { parts, separator } = { ...data, ...inputs };
	const list = (Array.isArray(parts) ? parts : parts == null ? [] : [parts]).filter((part) => part != null);
	return { text: list.map(asText).join(unescapeText(separator)), count: list.length };
};
