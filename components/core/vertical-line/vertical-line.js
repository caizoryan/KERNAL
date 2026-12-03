// Vertical line.
import { inputsOf } from "@lp/sdk/schema.js";

export const icon = "./vertical-line.svg";
export const schema = {
	...Object.fromEntries(Object.entries({ x: 0, y: 10, length: 100, strokeWeight: 5 }).map(([k, v]) => [k, { kind: "number", default: v }])),
	stroke: { kind: "colour", default: "black", group: "style" },
};
export const inputs = inputsOf(schema);
export const outputs = { marks: { kind: "marks" } };

export const transform = (inputs, data = {}) => {
	const p = { ...data, ...inputs };
	return {
		marks: [{ type: "line", points: [{ x: p.x, y: p.y }, { x: p.x, y: p.y + p.length }], stroke: p.stroke, strokeWeight: p.strokeWeight }],
	};
};
