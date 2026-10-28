import { word } from "../core/fold-geometry.js";
export const id = "fold-typer";
export const icon = "./icons/fold-typer.svg";
export const schema = {
	...Object.fromEntries(
		Object.entries({ rotate: 0, x: 0, y: 0, tracking: 0, scale: 1, bounding: 0, strokeWeight: 2 }).map(([key, value]) => [
			key,
			{ kind: "number", default: value },
		])
	),
	letter: { kind: "array", default: [] },
	string: { kind: "string", default: "" },
	fill: { kind: "colour", default: "white", group: "style" },
	stroke: { kind: "colour", default: "black", group: "style" },
};
export const inputs = {
	...Object.fromEntries(Object.entries(schema).map(([key, field]) => [key, { kind: field.kind }])),
	letter: { kind: "array", collect: true },
};
export const outputs = { marks: { kind: "marks" }, bounds: { kind: "object" } };
export const transform = (p) => {
	let letters = p.letter;
	if (Array.isArray(letters[0]) && letters.length === 1) letters = letters[0];
	const map = Object.fromEntries(letters.map((l) => [l.letter, l]));
	const result = word(p.string, p.x, p.y, map, p.scale, p.tracking, p.stroke, p.fill, p.strokeWeight, p.bounding);
	return {
		marks: result.marks.filter(Boolean),
		bounds: { width: result.width, height: result.height, x: result.x, y: result.y },
	};
};
