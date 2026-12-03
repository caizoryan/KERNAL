// Core rect draws one rounded rectangle and can be moved or resized in a Frame.

import { boxTransform, inputsOf, strokeStyle } from "@lp/sdk/schema.js";
import { boxHandle } from "@lp/sdk/handles.js";

export const icon = "./rect.svg";
export const schema = {
	...boxTransform(),
	cornerRadius: { kind: "number", default: 0, min: 0, group: "Style" },
	...strokeStyle({ fill: "#d46883", stroke: null }),
};
export const inputs = inputsOf(schema);
export const outputs = { marks: { kind: "marks" } };
export const transform = (inputs, data) => ({ marks: [{ type: "rect", ...data, ...inputs }] });
export const handle = (inputs, data) => boxHandle({ ...data, ...inputs });

export const displayHeight = 42;
export function display({ outputs, paintMarks, track }) {
	const canvas = document.createElement("canvas");
	canvas.className = "node-rect-preview";
	track(() => {
		const mark = outputs().marks?.[0];
		if (mark) paintMarks(canvas, [{ ...mark, x: 6, y: 3, width: 36, height: 26 }], { width: 48, height: 32, scale: Math.max(1, devicePixelRatio) });
	});
	return canvas;
}
