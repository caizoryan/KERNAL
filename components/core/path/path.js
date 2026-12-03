// Core path draws SVG path commands with an editable origin.

import { markBounds, translation } from "@lp/sdk/geometry.js";
import { inputsOf, position, strokeStyle } from "@lp/sdk/schema.js";
import { mountBox, moveXY } from "@lp/sdk/handles.js";
import { mountEditablePoints } from "@lp/sdk/point-editor.js";
import { pathPointAdapter } from "@lp/sdk/point-adapters.js";

export const icon = "./path.svg";
export const schema = {
	d: { kind: "string", default: "M0 100 A100 100 0 0 1 100 0 L100 100 Z", multiline: true },
	...position(50),
	...strokeStyle(),
	lineCap: { kind: "choice", options: ["butt", "round", "square"], default: "butt", group: "Style" },
	lineJoin: { kind: "choice", options: ["miter", "round", "bevel"], default: "miter", group: "Style" },
};
export const inputs = inputsOf(schema);
export const outputs = { marks: { kind: "marks" } };
const mark = (fields) => ({ ...fields, type: "path" });
export const transform = (inputs, data) => ({ marks: [mark({ ...data, ...inputs })] });

export function handle(inputs, data) {
	const box = markBounds(mark({ ...data, ...inputs }));
	if (!box) return;
	return {
		hit: ({ x, y }) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom,
		move: moveXY,
		mount(base) {
			const box = mountBox(base, {
				bounds: () => {
					const bounds = markBounds(mark(base.inputs()));
					if (!bounds) return { left: 0, top: 0, width: 0, height: 0 };
					const { left, top, right, bottom } = bounds;
					return { left, top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) };
				},
				move: (origin, dx, dy) => moveXY(origin, dx, dy, base.wired()),
			});
			return mountEditablePoints(base, box, {
				adapter: pathPointAdapter,
				geometry: () => base.inputs().d ?? "",
				fields: (d) => ({ d }),
				matrix: () => translation(base.inputs().x, base.inputs().y),
				readOnly: () => base.connected().includes("d"),
			});
		},
	};
}
