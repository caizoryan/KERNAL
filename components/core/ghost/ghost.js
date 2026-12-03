// Ghost outputs paragraphs and their fading annotation residue as text Marks.
import { GhostLayout } from "./ghost-layout.js";
import { inputsOf } from "@lp/sdk/schema.js";

export const icon = "./ghost.svg";
export const schema = {
	paragraphs: { kind: "array", default: [] },
	decay: { kind: "number", default: 0.0001 },
	residue: { kind: "array", default: [], hidden: true },
	width: { kind: "number", default: 80 },
	height: { kind: "number", default: 300 },
	textFontFamily: { kind: "string", default: "Times New Roman" },
	annotationFontFamily: { kind: "string", default: "Hermit" },
	fontSize: { kind: "number", default: 11 },
	leading: { kind: "number", default: 13 },
};
export const inputs = inputsOf(schema);
export const outputs = { marks: { kind: "marks" }, residue: { kind: "array" } };
export function transform(inputs, data = {}) {
	const p = { ...data, ...inputs };
	return { marks: [
		...p.paragraphs.map(({ text, x, y, width, height }) => ({ type: "text", text, x, y, width, height, fill: "black", fontSize: p.fontSize, fontFamily: p.textFontFamily, leading: p.leading })),
		...p.residue.map(({ text, x, y, decayed }) => ({ type: "text", text, x, y, fontSize: p.fontSize, fontFamily: p.annotationFontFamily, fill: "black", opacity: 1 - decayed })),
	], residue: p.residue };
}

export const displayHeight = 300;
export function display({ data, wired, edit }) {
	return GhostLayout({ data, editFields: (fields) => {
		const changes = Object.fromEntries(Object.entries(fields).filter(([name]) => !wired().includes(name)));
		if (Object.keys(changes).length) edit(changes);
	} })();
}
