// Split: the `text` cut at every `separator`, as the list `parts` and how many there are, `count`.
// `first` and `last` are the first and last part. An empty separator splits into characters (by code
// point, so an emoji stays whole); "\n" and "\t" typed in are a newline and a tab. `trim` "yes" trims
// spaces off each part, and `empty` "drop" leaves out parts with nothing in them (after trimming).

export const id = "split";
export const icon = "./icons/split.svg";

export const schema = {
	text: { kind: "string", default: "a, b, c" },
	separator: { kind: "string", default: "," },
	trim: { kind: "choice", options: ["yes", "no"], default: "yes" },
	empty: { kind: "choice", options: ["keep", "drop"], default: "keep" },
};
export const inputs = { text: { kind: "string" }, separator: { kind: "string" } };
export const outputs = { parts: { kind: "array" }, count: { kind: "number" }, first: { kind: "string" }, last: { kind: "string" } };

// "\n", "\t" and "\\" as typed in a one-line field.
export const unescape = (text) => String(text ?? "").replace(/\\([nt\\])/g, (_, c) => ({ n: "\n", t: "\t", "\\": "\\" })[c]);

export const transform = ({ text, separator }, data) => {
	const source = String(text ?? "");
	const by = unescape(separator);
	let parts = source === "" ? [] : by === "" ? Array.from(source) : source.split(by);
	if (data.trim !== "no") parts = parts.map((part) => part.trim());
	if (data.empty === "drop") parts = parts.filter((part) => part !== "");
	return { parts, count: parts.length, first: parts[0] ?? "", last: parts.at(-1) ?? "" };
};
