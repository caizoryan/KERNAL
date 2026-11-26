import { loadDisplay } from "../../core/display.js";
import { textHandle } from "../../core/text-handle.js";
import { runsError } from "../../core/field-kinds.js";
// A text mark: text wrapped inside the box at (x, y), width × height points.
// The first line's top sits at y; lines are `leading` points apart.

export const id = "text";
export const icon = "./text.svg";

export const schema = {
	text: { kind: "string", default: "text", multiline: true, group: "typography" },
	// Styled slices (Runs, see GLOSSARY.md): [{ text, weight?, fontStyle?, fill?, fontFamily?, fontSize?, leading? }].
	runs: { kind: "runs", default: [], group: "typography" },
	x: { kind: "number", default: 50, group: "transform" },
	y: { kind: "number", default: 50, group: "transform" },
	width: { kind: "number", default: 100, min: 0, group: "transform" },
	height: { kind: "number", default: 100, min: 0, group: "transform" },
	fontSize: { kind: "number", default: 12, min: 0, group: "typography" },
	leading: { kind: "number", default: null, min: 0, group: "typography" },
	fontFamily: { kind: "string", default: "sans-serif", control: "font", group: "typography" },
	fill: { kind: "colour", default: "black", group: "style" },
	weight: { kind: "number", default: null, min: 100, max: 900, step: 100, group: "typography" },
	align: { kind: "choice", options: ["left", "center", "right"], default: "left", group: "typography" },
	fontStyle: { kind: "choice", options: ["normal", "italic"], default: "normal", group: "typography" },
};

export const inputs = {
	fontFamily: { kind: "string" },
	fill: { kind: "colour" },
	text: { kind: "string" },
	x: { kind: "number" },
	y: { kind: "number" },
	width: { kind: "number" },
	height: { kind: "number" },
	fontSize: { kind: "number" },
};

export const outputs = {
	marks: { kind: "marks" },
};

// The node's runs when there are any and they are well formed; otherwise the node draws as plain text.
const validRuns = (runs) => (Array.isArray(runs) && runs.length > 0 && !runsError(runs) ? runs : null);

const graphicTransform = (inputs, data, context) => {
	if ("boundingBox" in data || "fontWeight" in data)
		return {
			marks: [
				{
					type: "text",
					...inputs,
					boundingBox: data.boundingBox ?? 0,
					fontWeight: data.fontWeight ?? 300,
					fontFamily: inputs.fontFamily,
					fill: inputs.fill,
				},
			],
		};
	return { marks: [textMark(inputs, data, context)] };
};

// The text mark a node draws: its inputs and data, with the runs ignored while `text` is wired (the
// incoming string draws in the node's style). The editor lays out the same mark to place its caret.
export const textMark = (inputs, data, context) => {
	const runs = context?.wired?.includes("text") ? null : validRuns(data.runs);
	return {
		type: "text",
		x: inputs.x,
		y: inputs.y,
		width: inputs.width,
		height: inputs.height,
		// With Runs, `text` is their concatenation.
		text: runs ? runs.map((run) => run.text).join("") : String(inputs.text ?? ""),
		fontSize: inputs.fontSize,
		leading: data.leading ?? inputs.fontSize,
		fontFamily: inputs.fontFamily,
		fill: inputs.fill,
		...(runs && { runs }),
		...(data.weight != null && { fontWeight: data.weight }),
		...(data.fontStyle === "italic" && { fontStyle: "italic" }),
		...(data.align && data.align !== "left" && { align: data.align }),
	};
};

export const transform = (inputs, data, context) => {
	const output = graphicTransform(inputs, data, context);
	return { ...output, handle: textHandle(inputs, textMark) };
};


export const display = await loadDisplay(() => import("./text-display.js"), "TextPreviewDisplay");
