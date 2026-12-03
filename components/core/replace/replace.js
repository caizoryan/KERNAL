// Replace: the `text` with `find` swapped for `with`, as `text`, and how many were swapped, `count`.
// `all` "no" swaps only the first. `match` "regex" reads `find` as a regular expression (`with` can
// then use $1, $2 for its groups); an invalid one errors the node. `case` "ignore" matches either case.
// "\n" and "\t" typed in are a newline and a tab. An empty `find` changes nothing.

import { inputsOf } from "@lp/sdk/schema.js";
import { unescapeText } from "@lp/sdk/text-fields.js";

export const icon = "./replace.svg";

export const schema = {
	text: { kind: "string", default: "" },
	find: { kind: "string", default: "" },
	with: { kind: "string", default: "" },
	all: { input: false, kind: "choice", options: ["yes", "no"], default: "yes" },
	match: { input: false, kind: "choice", options: ["text", "regex"], default: "text" },
	case: { input: false, kind: "choice", options: ["match", "ignore"], default: "match" },
};
export const inputs = inputsOf(schema);
export const outputs = { text: { kind: "string" }, count: { kind: "number" } };

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const transform = (inputs, data = {}) => {
	const { text, find, with: replacement } = { ...data, ...inputs };
	const source = String(text ?? "");
	const regex = data.match === "regex";
	const pattern = regex ? String(find ?? "") : escape(unescapeText(find));
	if (pattern === "") return { text: source, count: 0 };
	const flags = `${data.all === "no" ? "" : "g"}${data.case === "ignore" ? "i" : ""}`;
	let expression;
	try {
		expression = new RegExp(pattern, flags);
	} catch (error) {
		throw new Error(`find is not a valid regular expression: ${error.message}`);
	}
	const by = regex ? String(replacement ?? "") : unescapeText(replacement);
	let count = 0;
	// Counted as it goes; a regex's `with` keeps its $1, $2, an ordinary one is put in as it is.
	const out = source.replace(expression, (...args) => {
		count++;
		if (!regex) return by;
		const groups = typeof args.at(-1) === "object" ? args.at(-1) : undefined;
		const captures = args.slice(1, groups ? -3 : -2);
		return by.replace(/\$(\$|&|\d{1,2}|<([^>]*)>)/g, (token, what, name) =>
			what === "$" ? "$" : what === "&" ? args[0] : name !== undefined ? groups?.[name] ?? "" : captures[Number(what) - 1] ?? token);
	});
	return { text: out, count };
};
