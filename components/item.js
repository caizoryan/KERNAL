// Item: one entry of the list wired into `list`, the one at `index` (0 is the first; -1 the last,
// counting back from the end), as `value`, and the list's `count`. Past either end `wrap` "yes"
// goes round again; "no" gives nothing.

export const id = "item";
export const icon = "./icons/item.svg";

export const schema = {
	list: { kind: "array", default: [] },
	index: { kind: "number", default: 0 },
	wrap: { kind: "choice", options: ["no", "yes"], default: "no" },
};
export const inputs = { list: { kind: "array" }, index: { kind: "number" } };
export const outputs = { value: { kind: "string" }, count: { kind: "number" } };

export const transform = ({ list, index }, data) => {
	const items = Array.isArray(list) ? list : [];
	const count = items.length;
	let at = Math.trunc(Number(index) || 0);
	if (count && data.wrap === "yes") at = ((at % count) + count) % count;
	else if (at < 0) at += count;
	return { value: at >= 0 && at < count ? items[at] : undefined, count };
};
