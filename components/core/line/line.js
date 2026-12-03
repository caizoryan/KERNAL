// A line through its own editable endpoints, or any wired points.
import { pointsBounds } from "@lp/sdk/geometry.js";
import { mountDots } from "@lp/sdk/handles.js";
import { nearestOnPolyline } from "@lp/sdk/polygon-points.js";
import { inputsOf } from "@lp/sdk/schema.js";

export const icon = "./line.svg";
export const schema = {
	x1: { kind: "number", default: 50, group: "Transform" },
	y1: { kind: "number", default: 50, group: "Transform" },
	x2: { kind: "number", default: 250, group: "Transform" },
	y2: { kind: "number", default: 250, group: "Transform" },
	strokeWeight: { kind: "number", default: 1, min: 0, group: "Style" },
	stroke: { kind: "colour", default: "black", group: "Style" },
	points: { kind: "points", default: null },
};
export const inputs = inputsOf(schema);
export const outputs = { marks: { kind: "marks" } };
const drawn = ({ points, x1, y1, x2, y2 }) => points ?? [{ x: x1, y: y1 }, { x: x2, y: y2 }];
export function transform(inputs, data) {
	const fields = { ...data, ...inputs };
	return { marks: [{ type: "line", points: drawn(fields), stroke: fields.stroke, strokeWeight: fields.strokeWeight }] };
}
const moved = (origin, dx, dy, wired, ends = [1, 2]) => {
	if (origin.points || wired.includes("points")) return {};
	return Object.fromEntries(ends.flatMap((end) => [[`x${end}`, dx], [`y${end}`, dy]])
		.filter(([field]) => !wired.includes(field)).map(([field, by]) => [field, origin[field] + by]));
};
export function handle(inputs, data) {
	const points = drawn({ ...data, ...inputs });
	return {
		bounds: pointsBounds(points),
		hit: (at) => (nearestOnPolyline(points, false, at)?.distance ?? Infinity) <= 6,
		move: moved,
		mount: (base) => mountDots(base, {
			dots: () => {
				const current = base.inputs();
				if (current.points || base.connected().includes("points")) return [];
				return [1, 2].map((key) => ({
					key, x: current[`x${key}`], y: current[`y${key}`],
					fields: (origin, dx, dy) => moved(origin, dx, dy, base.wired(), [key]),
				}));
			},
		}),
	};
}
