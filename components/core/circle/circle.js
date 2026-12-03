// Core circle draws a circle and exposes its centre and radius in a Frame.

import { inputsOf, position, strokeStyle } from "@lp/sdk/schema.js";
import { circleHandle } from "@lp/sdk/handles.js";

export const icon = "./circle.svg";
export const schema = {
	...position(100),
	radius: { kind: "number", default: 50, min: 0, group: "Transform" },
	...strokeStyle(),
};
export const inputs = inputsOf(schema);
export const outputs = { marks: { kind: "marks" } };
export function transform(inputs, data) {
	const fields = { ...data, ...inputs };
	return { marks: [{ ...fields, type: "circle", radius: Math.abs(fields.radius) }] };
}

export const handle = (inputs, data) => circleHandle({ ...data, ...inputs });
