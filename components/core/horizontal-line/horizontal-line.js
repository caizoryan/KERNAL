// Horizontal line with optional end taper.
import { inputsOf } from "@lp/sdk/schema.js";

export const icon = "./horizontal-line.svg";
export const schema = {
	x: { kind: "number", default: 0, group: "transform" },
	y: { kind: "number", default: 10, group: "transform" },
	length: { kind: "number", default: 100, group: "transform" },
	stroke: { kind: "colour", default: "black", group: "style" },
	strokeWeight: { kind: "number", default: 5, group: "style" },
	taper: { kind: "number", default: 0, min: 0, max: 100, group: "style" },
};
export const inputs = inputsOf(schema);
export const outputs = { marks: { kind: "marks" } };

export const transform = (inputs, data = {}) => {
	const p = { ...data, ...inputs };
	const taper = Math.min(100, Math.max(0, p.taper ?? 0));
	if (taper === 0) {
		return {
			marks: [{ type: "line", points: [{ x: p.x, y: p.y }, { x: p.x + p.length, y: p.y }], stroke: p.stroke, strokeWeight: p.strokeWeight }],
		};
	}
	const end = p.x + p.length;
	const middle = p.x + p.length / 2;
	const halfWeight = p.strokeWeight / 2;
	const endHalfWeight = halfWeight * (1 - taper / 100);
	return {
		marks: [{
			type: "polygon",
			points: [
				{ x: p.x, y: p.y - endHalfWeight },
				{ x: middle, y: p.y - halfWeight },
				{ x: end, y: p.y - endHalfWeight },
				{ x: end, y: p.y + endHalfWeight },
				{ x: middle, y: p.y + halfWeight },
				{ x: p.x, y: p.y + endHalfWeight },
			],
			fill: p.stroke,
			stroke: null,
		}],
	};
};
