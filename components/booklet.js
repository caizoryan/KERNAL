// The legacy booklet was an unfinished display with no evaluation outputs.
export const id = "booklet";
export const schema = {
	sheets: { kind: "array", default: [] },
	draw: { kind: "array", default: [] },
	index: { kind: "number", default: 0 },
};
export const inputs = { sheets: { kind: "array" }, draw: { kind: "array" }, index: { kind: "number" } };
export const outputs = {};
export const transform = () => ({});
