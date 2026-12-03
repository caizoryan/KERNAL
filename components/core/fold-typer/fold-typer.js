// Fold typer: lays out a string using letter definitions from `core/fold` nodes.
import { inputsOf } from "@lp/sdk/schema.js";
import { foldWord } from "@lp/sdk/fold-geometry.js";

export const icon = "./fold-typer.svg";
export const schema = {
	...Object.fromEntries(Object.entries({ rotate: 0, x: 0, y: 0, tracking: 0, scale: 1, bounding: 0, strokeWeight: 2 }).map(([key, value]) => [key, { kind: "number", default: value }])),
	letter: { kind: "array", default: [], collect: true },
	string: { kind: "string", default: "" },
	fill: { kind: "colour", default: "white", group: "style" },
	stroke: { kind: "colour", default: "black", group: "style" },
};
export const inputs = inputsOf(schema);
export const outputs = { marks: { kind: "marks" }, bounds: { kind: "object" } };

export const transform = (inputs, data = {}) => {
	const p = { ...data, ...inputs };
	let letters = Array.isArray(p.letter) ? p.letter : [];
	if (Array.isArray(letters[0]) && letters.length === 1) letters = letters[0];
	const map = Object.fromEntries(letters.filter(Boolean).map((item) => [item.letter, item]));
	const result = foldWord(p.string, p.x, p.y, map, p.scale, p.tracking, p.stroke, p.fill, p.strokeWeight, p.bounding);
	return {
		marks: result.marks.filter(Boolean),
		bounds: { width: result.width, height: result.height, x: result.x, y: result.y },
	};
};
