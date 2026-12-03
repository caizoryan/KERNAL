// Core image loads a source image and keeps its native aspect ratio when resized.

import { imageFor } from "@lp/sdk/media.js";
import { mountBox, moveXY } from "@lp/sdk/handles.js";
import { inputsOf, position } from "@lp/sdk/schema.js";

export const icon = "./image.svg";
export const schema = {
	src: { kind: "string", default: "" },
	...position(50),
	width: { kind: "number", default: 100, min: 0, group: "Transform" },
};
export const inputs = inputsOf(schema);
export const outputs = { marks: { kind: "marks" } };
const dimensions = ({ src, width }, invalidate) => {
	const source = imageFor(src, invalidate);
	return { source, height: source?.naturalWidth ? width * source.naturalHeight / source.naturalWidth : width };
};
export function transform(inputs, data, { invalidate }) {
	const fields = { ...data, ...inputs };
	if (!fields.src) return { marks: [] };
	const { height, source } = dimensions(fields, invalidate);
	return { marks: [{ type: "image", ...fields, height, ...(source?.naturalWidth && { source }) }] };
}
export function handle(_inputs, _data, { marks }) {
	const mark = marks[0];
	if (!mark) return;
	return {
		hit: ({ x, y }) => x >= mark.x && x <= mark.x + mark.width && y >= mark.y && y <= mark.y + mark.height,
		move: moveXY,
		mount: (base) => mountBox(base, {
			bounds: () => {
				const fields = base.inputs();
				return { left: fields.x, top: fields.y, width: fields.width, height: dimensions(fields).height };
			},
			move: (origin, dx, dy) => moveXY(origin, dx, dy, base.wired()),
			resize: (grip) => (origin, dx) => {
				if (base.wired().includes("width")) return {};
				const west = grip.includes("w");
				const width = Math.max(0, origin.width + (west ? -dx : dx));
				return { width, ...(west && !base.wired().includes("x") && { x: origin.x + origin.width - width }) };
			},
			grips: ["e", "w"],
		}),
	};
}
