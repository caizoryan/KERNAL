import { marksToCommands } from "../../core/drawing.js";
import { loadDisplay } from "../../core/display.js";
export const id = "ghost";
export const display = await loadDisplay(() => import("./ghost-display.js"), "GhostDisplay");
export const schema = {
	paragraphs: { kind: "ghost-layout", default: [] },
	decay: { kind: "number", default: 0.0001 },
	residue: { kind: "array", default: [], hidden: true },
	width: { kind: "number", default: 80 },
	height: { kind: "number", default: 300 },
	textFontFamily: { kind: "string", default: "Times New Roman" },
	annotationFontFamily: { kind: "string", default: "Hermit" },
	fontSize: { kind: "number", default: 11 },
	leading: { kind: "number", default: 13 },
};
export const inputs = {
	paragraphs: { kind: "array" },
	decay: { kind: "number" },
	residue: { kind: "array" },
	width: { kind: "number" },
	height: { kind: "number" },
	textFontFamily: { kind: "string" },
	annotationFontFamily: { kind: "string" },
	fontSize: { kind: "number" },
	leading: { kind: "number" },
};
export const outputs = { marks: { kind: "marks" } };
const graphicTransform = (props, data) => ({
	marks: [
		...props.paragraphs.map((p) => ({
			type: "text",
			text: p.text,
			x: p.x,
			y: p.y,
			width: p.width,
			height: p.height,
			fill: "black",
			fontSize: props.fontSize,
			fontFamily: props.textFontFamily,
			leading: props.leading,
		})),
		...props.residue.map((p) => ({
			type: "text",
			text: p.text,
			y: p.y,
			x: p.x,
			fontSize: props.fontSize,
			fontFamily: props.annotationFontFamily,
			fill: "black",
			opacity: 1 - p.decayed,
		})),
	],
	residue: props.residue,
});

export const transform = (inputs, data) => {
	const output = graphicTransform(inputs, data);
	const commands = marksToCommands(output.marks);
	return { ...output, draw: ["Group", { draw: commands }] };
};
