// Item: one entry of the list wired into `list`, at `index` (negative counts from the end), with optional wrapping.
import { inputsOf } from "@lp/sdk/schema.js";

export const icon = "./item.svg";
export const schema = {
	list: { kind: "array", default: [] },
	index: { kind: "number", default: 0 },
	wrap: { kind: "choice", options: ["no", "yes"], default: "no", input: false },
};
export const inputs = inputsOf(schema);
export const outputs = { value: { kind: "string" }, count: { kind: "number" } };

export const transform = (inputs, data = {}) => {
	const { list, index } = { ...data, ...inputs };
	const items = Array.isArray(list) ? list : [];
	const count = items.length;
	let at = Math.trunc(Number(index) || 0);
	if (count && data.wrap === "yes") at = ((at % count) + count) % count;
	else if (at < 0) at += count;
	return { value: at >= 0 && at < count ? items[at] : undefined, count };
};
