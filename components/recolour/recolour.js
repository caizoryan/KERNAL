import { paletteColour } from "../../core/palette-colour.js";

// Recolour each vector mark in traversal order, leaving geometry and groups intact. Fill and stroke
// are set separately, like the path component: each is one colour, or a palette when several
// colours are wired in (picked per mark by `colourOrder`). A null fill or stroke means none.
// The `colour` input is the older single colour: wired, it is the palette for both fill and stroke
// wherever `fill` or `stroke` is not wired.
export const id = "recolour";
export const icon = "../colour/colour.svg";
export const schema = {
	fill: { kind: "colour", default: "white", group: "style" },
	stroke: { kind: "colour", default: "white", group: "style" },
	strokeWeight: { kind: "number", default: 1, min: 0, step: 0.1, group: "style" },
	colourOrder: { kind: "choice", options: ["ordered", "random"], default: "ordered" },
};
export const inputs = {
	marks: { kind: "marks", collect: true },
	fill: { kind: "colour", collect: true },
	stroke: { kind: "colour", collect: true },
	colour: { kind: "colour", collect: true },
	strokeWeight: { kind: "number" },
};
export const outputs = { marks: { kind: "marks" } };

const VECTORS = new Set(["circle", "rect", "line", "quad", "polygon", "path"]);

const wiredPalette = (value) => [value ?? []].flat(Infinity).filter((colour) => colour != null);

export function transform(inputs, data) {
	const both = wiredPalette(inputs.colour);
	const paletteFor = (field) => {
		const wired = wiredPalette(inputs[field]);
		if (wired.length) return wired;
		if (both.length) return both;
		return [data[field] ?? null];
	};
	const fills = paletteFor("fill");
	const strokes = paletteFor("stroke");
	let index = 0;
	const recolour = (mark) => {
		if (!mark || typeof mark !== "object") return mark;
		if (mark.type === "group") return { ...mark, marks: (mark.marks ?? []).flat(Infinity).map(recolour) };
		if (!VECTORS.has(mark.type)) return mark;
		const i = index++;
		return {
			...mark,
			fill: paletteColour(fills, i, data.colourOrder),
			stroke: paletteColour(strokes, i, data.colourOrder),
			strokeWeight: inputs.strokeWeight ?? data.strokeWeight,
		};
	};
	return { marks: (inputs.marks ?? []).flat(Infinity).map(recolour) };
}
