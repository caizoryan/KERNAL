// Core frame is a page of fixed size. Dropped or wired marks are drawn on its paper.

import { boxHandle } from "@lp/sdk/handles.js";
import { inputsOf } from "@lp/sdk/schema.js";

export const icon = "./frame.svg";
export const schema = {
	width: { kind: "number", default: 400, min: 1, group: "Transform" },
	height: { kind: "number", default: 300, min: 1, group: "Transform" },
	background: { kind: "colour", default: "#ffffff", group: "Style", input: false },
	renderer: { kind: "choice", options: ["canvas", "svg"], default: "canvas", input: false },
	dpi: { kind: "number", default: 300, min: 1, max: 600, input: false },
	handles: { kind: "choice", options: ["on", "off"], default: "on", input: false },
};
export const inputs = inputsOf(schema, { marks: { kind: "marks", collect: true } });
export const container = "marks";
export const handles = "level";
export const outputs = { marks: { kind: "marks" } };
export const transform = ({ marks = [] }) => ({ marks: marks.flat(Infinity) });
export const handle = (inputs, data) => ({
	...boxHandle({ ...data, ...inputs, x: 0, y: 0 }, { movable: false, min: 1 }),
	frame: true,
	editable: data.handles !== "off",
});
