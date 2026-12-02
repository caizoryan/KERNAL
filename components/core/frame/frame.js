// Core frame: a page of fixed size that collects the marks wired into it (or dropped into it as a Container).
export const schema = {
	width: { kind: "number", default: 400, min: 1, group: "Transform" },
	height: { kind: "number", default: 300, min: 1, group: "Transform" },
	background: { kind: "colour", default: "#ffffff", group: "Style" },
	marks: { kind: "marks", collect: true },
};
export const container = "marks";
export const outputs = { marks: { kind: "marks" } };
export const transform = ({ marks = [] }) => ({ marks: marks.flat() });
