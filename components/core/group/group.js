// Core group applies a transform to collected marks and their nested Handles.

import { groupMatrix, markBounds, unionBounds } from "@lp/sdk/geometry.js";
import { mountBox, mountDots, moveXY } from "@lp/sdk/handles.js";
import { focusOrigin, inputsOf, position } from "@lp/sdk/schema.js";
import { rotatedGroup, scaledGroup } from "@lp/sdk/transform-handles.js";

export const icon = "./group.svg";
export const schema = {
	...position(),
	rotation: { kind: "number", default: 0, group: "Transform" },
	scale: { kind: "number", default: 1, group: "Transform" },
	...focusOrigin,
	opacity: { kind: "number", default: 1, min: 0, max: 1, step: 0.01, group: "Style" },
};
export const inputs = inputsOf(schema, { marks: { kind: "marks", collect: true } });
export const outputs = { marks: { kind: "marks" } };
export const handles = "level";
export const container = "marks";
const group = ({ marks = [], ...fields }) => ({ ...fields, type: "group", marks: marks.flat(Infinity) });
export const transform = (inputs, data) => ({ marks: [group({ ...data, ...inputs })] });

export function handle(inputs, data) {
	const mark = group({ ...data, ...inputs });
	const box = markBounds(mark);
	if (!box) return;
	return {
		hit: ({ x, y }) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom,
		matrix: groupMatrix(mark),
		bounds: unionBounds(mark.marks.map(markBounds)),
		move: moveXY,
		mount(base) {
			const layer = document.createElement("div");
			const boxOf = (fields) => markBounds(group(fields));
			layer.append(mountBox(base, {
				bounds: () => {
					const bounds = boxOf(base.inputs());
					if (!bounds) return { left: 0, top: 0, width: 0, height: 0 };
					const { left, top, right, bottom } = bounds;
					return { left, top, width: right - left, height: bottom - top };
				},
				move: (origin, dx, dy) => moveXY(origin, dx, dy, base.wired()),
				resize: (grip) => (origin, dx, dy) => {
					const bounds = boxOf(origin);
					return bounds ? scaledGroup(origin, bounds, grip, dx, dy, base.wired()) : {};
				},
			}), mountDots(base, {
				dots: () => {
					const bounds = boxOf(base.inputs());
					if (!bounds) return [];
					const x = (bounds.left + bounds.right) / 2;
					const y = bounds.top - 20 / base.scale();
					const centre = { x, y: (bounds.top + bounds.bottom) / 2 };
					return [{ key: "rotate", x, y, fields: (origin, dx, dy) => rotatedGroup(origin, centre, { x, y }, dx, dy, base.wired()) }];
				},
			}));
			return layer;
		},
	};
}
