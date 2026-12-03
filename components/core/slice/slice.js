// Slice: the characters of `text` from `start` up to (not including) `end`, as `text`, and the
// whole text's `length`. Counted by code point, so an emoji is one character. Negative positions
// count back from the end (-1 is the last character); an empty `end` runs to the end.

import { inputsOf } from "@lp/sdk/schema.js";
export const icon = "./slice.svg";

export const schema = {
	text: { kind: "string", default: "" },
	start: { kind: "number", default: 0 },
	end: { kind: "number", default: null },
};
export const inputs = inputsOf(schema);
export const outputs = { text: { kind: "string" }, length: { kind: "number" } };

export const transform = (inputs, data) => {
	const { text, start, end } = { ...data, ...inputs };
	const characters = Array.from(String(text ?? ""));
	const to = end == null || end === "" || !Number.isFinite(Number(end)) ? undefined : Math.trunc(Number(end));
	return { text: characters.slice(Math.trunc(Number(start) || 0), to).join(""), length: characters.length };
};
