import { inputsOf } from "@lp/sdk/schema.js";
import { unescapeText } from "@lp/sdk/text-fields.js";
// Split: the `text` cut at every `separator`, as the list `parts` and how many there are, `count`.
// `first` and `last` are the first and last part. An empty separator splits into characters (by code
// point, so an emoji stays whole); "\n" and "\t" typed in are a newline and a tab. `trim` "yes" trims
// spaces off each part, and `empty` "drop" leaves out parts with nothing in them (after trimming).

export const icon = "./split.svg";

export const schema = {
	text: { kind: "string", default: "a, b, c" },
	separator: { kind: "string", default: "," },
	trim: { input: false, kind: "choice", options: ["yes", "no"], default: "yes" },
	empty: { input: false, kind: "choice", options: ["keep", "drop"], default: "keep" },
};
export const inputs = inputsOf(schema);
export const outputs = { parts: { kind: "array" }, count: { kind: "number" }, first: { kind: "string" }, last: { kind: "string" } };

export const transform = (inputs, data = {}) => {
	const { text, separator } = { ...data, ...inputs };
	const source = String(text ?? "");
	const by = unescapeText(separator);
	let parts = source === "" ? [] : by === "" ? Array.from(source) : source.split(by);
	if (data.trim !== "no") parts = parts.map((part) => part.trim());
	if (data.empty === "drop") parts = parts.filter((part) => part !== "");
	return { parts, count: parts.length, first: parts[0] ?? "", last: parts.at(-1) ?? "" };
};
