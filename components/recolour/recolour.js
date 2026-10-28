import { paletteColour } from "../../core/palette-colour.js";

// Recolour each vector mark in traversal order, leaving geometry and groups intact.
export const id = "recolour";
export const icon = "../colour/colour.svg";
export const schema = {
	colour: { kind: "colour", default: "white" },
	colourOrder: { kind: "choice", options: ["ordered", "random"], default: "ordered" },
	strokeWeight: { kind: "number", default: 1, min: 0, step: 0.1 },
};
export const inputs = {
	marks: { kind: "marks", collect: true },
	colour: { kind: "colour", collect: true },
	strokeWeight: { kind: "number" },
};
export const outputs = { marks: { kind: "marks" } };

const VECTORS = new Set(["circle", "rect", "line", "quad", "polygon", "path"]);

export function transform(inputs, data) {
	const palette = inputs.colour.flat(Infinity).filter((colour) => colour != null);
	if (!palette.length && data.colour != null) palette.push(data.colour);
	let index = 0;
	const recolour = (mark) => {
		if (!mark || typeof mark !== "object") return mark;
		if (mark.type === "group") return { ...mark, marks: (mark.marks ?? []).flat(Infinity).map(recolour) };
		if (!VECTORS.has(mark.type)) return mark;
		const colour = paletteColour(palette, index++, data.colourOrder);
		return { ...mark, fill: colour, stroke: colour, strokeWeight: inputs.strokeWeight };
	};
	return { marks: inputs.marks.flat(Infinity).map(recolour) };
}
