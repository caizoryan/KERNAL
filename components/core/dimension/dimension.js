import { boxHandle } from "@lp/sdk/handles.js";

// A dimension: a box at x, y, width × height points, set by hand on a Frame rather than on the node.
// It draws nothing; wire its `marks` into a Frame and, while the node is selected, the Frame shows
// the box to move and resize. Its four values come out as numbers for other nodes. A wired value
// passes through and its side of the box stays put.

export const id = "dimension";
export const icon = "./dimension.svg";

export const schema = {
	x: { kind: "number", default: 50 },
	y: { kind: "number", default: 50 },
	width: { kind: "number", default: 100, min: 0 },
	height: { kind: "number", default: 100, min: 0 },
};

export const inputs = {
	x: { kind: "number" },
	y: { kind: "number" },
	width: { kind: "number" },
	height: { kind: "number" },
};

export const outputs = {
	// Draws nothing: its marks carry its Handle into a Frame (ADR 0028).
	marks: { kind: "marks" },
	x: { kind: "number" },
	y: { kind: "number" },
	width: { kind: "number" },
	height: { kind: "number" },
};

export const transform = (inputs, data) => ({ marks: [], ...Object.fromEntries(Object.keys(schema).map((name) => [name, inputs[name] ?? data[name]])) });

export const handle = (inputs, data) => boxHandle({ ...data, ...inputs });

export function editOutput(output, value, { wired }) {
	if (!Object.hasOwn(inputs, output) || !Number.isFinite(value)) return null;
	if (schema[output].min !== undefined && !wired.includes(output)) value = Math.max(schema[output].min, value);
	return { input: output, value };
}
