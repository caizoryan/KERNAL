import { boxHandle } from "../core/handles.js";

// A dimension: a box at x, y, width × height points, set by hand on a Frame rather than on the node.
// It draws nothing; wire its `handle` into a Frame and, while the node is selected, the Frame shows
// the box to move and resize. Its four values come out as numbers for other nodes. A wired value
// passes through and its side of the box stays put.

export const id = "dimension";
export const icon = "./icons/dimension.svg";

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

export const transform = ({ x, y, width, height }, _data, { wired = [] } = {}) => ({
	marks: [],
	x, y, width, height,
	handle: {
		...boxHandle({ x, y, width, height }),
		editOutput(input, value) {
			if (!Object.hasOwn(inputs, input) || !Number.isFinite(value)) return null;
			if (schema[input].min !== undefined && !wired.includes(input)) value = Math.max(schema[input].min, value);
			return { input, value };
		},
	},
});
