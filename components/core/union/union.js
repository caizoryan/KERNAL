// A single vector outline from wired shapes, with optional inset or outset padding.
import { markBounds } from "@lp/sdk/geometry.js";
import { mountBox } from "@lp/sdk/handles.js";
import { markShapes, memoMarkGeometry } from "@lp/sdk/mark-rings.js";
import { offsetRings, unionRings } from "@lp/sdk/polygon-ops.js";
import { inputsOf, strokeStyle } from "@lp/sdk/schema.js";

export const icon = "./union.svg";
export const schema = {
	precision: { kind: "number", default: 1, min: 0.05 },
	padding: { kind: "number", default: 0 },
	paddingJoin: { kind: "choice", options: ["miter", "round", "bevel"], default: "miter", input: false },
	...strokeStyle(),
	lineCap: { kind: "choice", options: ["butt", "round", "square"], default: "butt", input: false, group: "Style" },
	lineJoin: { kind: "choice", options: ["miter", "round", "bevel"], default: "miter", input: false, group: "Style" },
};
export const container = "marks";
export const handles = "level";
export const inputs = inputsOf(schema, { marks: { kind: "marks", collect: true } });
export const outputs = { marks: { kind: "marks" } };

const coordinate = (n) => Math.round(n * 100) / 100;
const toD = (ring) => `M${ring.map(([x, y]) => `${coordinate(x)} ${coordinate(y)}`).join("L")}Z`;
const unclose = (ring) => {
	const first = ring[0];
	const last = ring.at(-1);
	return first[0] === last[0] && first[1] === last[1] ? ring.slice(0, -1) : ring;
};

export const outline = memoMarkGeometry((marks, precision, padding = 0, join = "miter") => {
	const rings = markShapes(marks, precision).flatMap((shape) => shape.rings);
	if (!rings.length) return "";
	return padding
		? offsetRings(rings, padding, { join, tolerance: (precision || 1) / 10 }).map(toD).join("")
		: unionRings(rings).flatMap((polygon) => polygon.map((ring) => toD(unclose(ring)))).join("");
});

const pathOf = ({ marks, precision, padding, paddingJoin }) => ({ type: "path", d: outline(marks, precision, padding, paddingJoin) });
export function transform(inputs, data) {
	const fields = { ...data, ...inputs };
	const path = pathOf(fields);
	const { fill, stroke, strokeWeight, lineJoin, lineCap } = fields;
	return { marks: path.d ? [{ ...path, fill, stroke, strokeWeight, lineJoin, lineCap }] : [] };
}

export function handle(_inputs, _data, result) {
	const bounds = markBounds(result.marks[0]);
	if (!bounds) return;
	return {
		bounds,
		hit: ({ x, y }) => x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom,
		mount: (base) => mountBox(base, {
			bounds: () => {
				const { left, right, top, bottom } = markBounds(pathOf(base.inputs())) ?? { left: 0, right: 0, top: 0, bottom: 0 };
				return { left, top, width: right - left, height: bottom - top };
			},
		}),
	};
}
