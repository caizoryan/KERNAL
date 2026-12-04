// Schema presets shared by Core components and the input metadata derived from their fields.

export function inputsOf(schema, extra = {}) {
	const inputs = {};
	for (const [field, { input, kind, collect }] of Object.entries(schema)) {
		if (input === false) continue;
		inputs[field] = { kind, ...(collect && { collect }), ...input };
	}
	return { ...inputs, ...extra };
}

const number = (value, group, limits) => ({ kind: "number", default: value, group, ...limits });
const colour = (value) => ({ kind: "colour", default: value, group: "Style" });

export const position = (x = 0, y = x) => ({ x: number(x, "Transform"), y: number(y, "Transform") });
export const boxTransform = ({ x = 50, y = 50, width = 100, height = 100, min = 0 } = {}) => ({
	...position(x, y),
	width: number(width, "Transform", { min }),
	height: number(height, "Transform", { min }),
});
export const strokeStyle = ({ fill = null, stroke = "black" } = {}) => ({
	strokeWeight: number(1, "Style", { min: 0 }),
	fill: colour(fill),
	stroke: colour(stroke),
});
export const focusOrigin = {
	originX: number(0, "Transform"),
	originY: number(0, "Transform"),
};
export const effectCanvas = {
	...boxTransform({ x: 0, y: 0, width: 300, height: 300, min: 1 }),
	resolution: number(1, "Effect", { min: 0.1, input: false }),
};
export const typography = {
	fontFamily: { kind: "string", default: "sans-serif", control: "font", group: "Typography" },
	fontSize: number(12, "Typography", { min: 0 }),
	leading: number(null, "Typography", { min: 0 }),
	letterSpacing: number(0, "Typography", { step: 0.1 }),
	weight: number(null, "Typography", { min: 100, max: 900, step: 100 }),
	fontStyle: { kind: "choice", options: ["normal", "italic"], default: "normal", group: "Typography" },
	align: { kind: "choice", options: ["left", "center", "right"], default: "left", group: "Typography" },
};
