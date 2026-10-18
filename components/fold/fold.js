import { marksToCommands } from "../../core/drawing.js";
import { letter } from "../../core/fold-geometry.js";
import { loadDisplay } from "../../core/display.js";
export const id = "fold";
export const display = await loadDisplay(() => import("./fold-display.js"), "FoldDisplay");
export const schema = {
	lines: {
		kind: "fold-lines",
		default: [
			[8, 14],
			[14, 72],
		],
	},
	letter: { kind: "string", default: "" },
	...Object.fromEntries(
		Object.entries({ width: 80, height: 300, rotate: 0, x: 0, y: 0, strokeWeight: 2, bounding: 0 }).map(([key, value]) => [
			key,
			{ kind: "number", default: value },
		])
	),
	fill: { kind: "colour", default: "white" },
	stroke: { kind: "colour", default: "black" },
};
export const inputs = Object.fromEntries(Object.entries(schema).map(([key, field]) => [key, { kind: field.kind }]));
export const outputs = { marks: { kind: "marks" }, lines: { kind: "array" }, letter: { kind: "object" } };
export const transform = (p) => {
	const marks = letter(p.x, p.y, p.width, p.height, p.lines, { rotate: [p.rotate] }, p.stroke, p.fill, p.strokeWeight, p.bounding);
	return {
		marks,
		draw: ["Group", { draw: marksToCommands(marks) }],
		lines: structuredClone(p.lines),
		letter: { letter: p.letter, width: p.width, height: p.height, lines: structuredClone(p.lines), rotate: p.rotate },
	};
};
