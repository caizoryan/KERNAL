// A polygon or open polyline drawn from editable points, turned around the centre of their bounds.
import { applyMatrix, groupMatrix, markBounds, pointsBounds } from "@lp/sdk/geometry.js";
import { mountBox, moveXY } from "@lp/sdk/handles.js";
import { parsePoints } from "@lp/sdk/polygon-points.js";
import { mountEditablePoints } from "@lp/sdk/point-editor.js";
import { polygonPointAdapter } from "@lp/sdk/point-adapters.js";
import { inputsOf, position, strokeStyle } from "@lp/sdk/schema.js";

export const icon = "./polygon.svg";
export const schema = {
	points: { kind: "string", default: "0,100 50,0 100,100" },
	closed: { kind: "boolean", default: true, input: false },
	...position(50),
	rotation: { kind: "number", default: 0, group: "Transform" },
	...strokeStyle({ fill: "#d46883" }),
	lineJoin: { kind: "choice", options: ["miter", "round", "bevel"], default: "miter", input: false, group: "Style" },
};
export const inputs = inputsOf(schema);
export const outputs = { marks: { kind: "marks" } };

function matrix(fields) {
	const box = pointsBounds(parsePoints(fields.points));
	const originX = box ? (box.left + box.right) / 2 : 0;
	const originY = box ? (box.top + box.bottom) / 2 : 0;
	return groupMatrix({ ...fields, originX, originY });
}

function placedPoints(fields) {
	const placement = matrix(fields);
	return parsePoints(fields.points).map((point) => applyMatrix(placement, point));
}

export function transform(inputs, data) {
	const fields = { ...data, ...inputs };
	const points = placedPoints(fields);
	const { stroke, strokeWeight, lineJoin, fill } = fields;
	const line = { points, stroke, strokeWeight, lineJoin };
	return { marks: points.length < 2 ? [] : [fields.closed && points.length >= 3 ? { ...line, type: "polygon", fill } : { ...line, type: "line" }] };
}

const boundsOf = (fields) => markBounds({ type: "polygon", points: placedPoints(fields) });

export function handle(inputs, data) {
	const bounds = boundsOf({ ...data, ...inputs });
	if (!bounds) return;
	return {
		bounds,
		hit: ({ x, y }) => x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom,
		move: moveXY,
		mount(base) {
			const box = mountBox(base, {
				bounds: () => {
					const { left, right, top, bottom } = boundsOf(base.inputs()) ?? { left: 0, right: 0, top: 0, bottom: 0 };
					return { left, top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) };
				},
				move: (origin, dx, dy) => moveXY(origin, dx, dy, base.wired()),
			});
			return mountEditablePoints(base, box, {
				adapter: polygonPointAdapter,
				geometry: () => base.inputs(),
				fields: ({ points, closed }) => {
					const origin = base.inputs();
					const written = { points, closed };
					const before = matrix(origin);
					const after = matrix({ ...origin, points });
					const wired = base.wired();
					if (!wired.includes("x")) written.x = origin.x + before[4] - after[4];
					if (!wired.includes("y")) written.y = origin.y + before[5] - after[5];
					return written;
				},
				matrix: () => matrix(base.inputs()),
				readOnly: () => base.connected().includes("points"),
			});
		},
	};
}
