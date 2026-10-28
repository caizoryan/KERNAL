import { loadDisplay } from "../../core/display.js";
export const id = "ghost";
export const icon = "./ghost.svg";
export const display = await loadDisplay(() => import("./ghost-display.js"), "GhostDisplay");
export const schema = {
	paragraphs: { kind: "ghost-layout", default: [] },
	decay: { kind: "number", default: 0.0001 },
	residue: { kind: "array", default: [], hidden: true },
	width: { kind: "number", default: 80, group: "transform" },
	height: { kind: "number", default: 300, group: "transform" },
	textFontFamily: { kind: "string", default: "Times New Roman", control: "font", group: "typography" },
	annotationFontFamily: { kind: "string", default: "Hermit", control: "font", group: "typography" },
	fontSize: { kind: "number", default: 11, group: "typography" },
	leading: { kind: "number", default: 13, group: "typography" },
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
export const transform = (props) => ({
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
