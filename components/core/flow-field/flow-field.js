import { cells, field2D } from "@lp/sdk/swirl-field.js";
import { lineGlyph } from "@lp/sdk/line-glyph.js";
import { swirlHandle } from "@lp/sdk/swirl-handle.js";

// A two-dimensional flow field: the swirl's flow maths with a fixed line glyph. It has no marks
// input; colour and background remain separate so either can be wired independently.
export const id = "flow-field";
export const icon = "./flow-field.svg";

export const schema = {
	width: { kind: "number", default: 500, min: 1, group: "transform" },
	height: { kind: "number", default: 500, min: 1, group: "transform" },
	stroke: { kind: "number", default: 1.4, min: 0, step: 0.1, group: "style" },
	difference: { kind: "number", default: 1.2, min: 0, step: 0.1, group: "field" },
	length: { kind: "number", default: 22, min: 0, group: "field" },
	taper: { kind: "number", default: 0, min: 0, max: 100, group: "style" },
	spacing: { kind: "number", default: 34, min: 1, group: "field" },
	spacingDiff: { kind: "number", default: 0, min: -3, max: 3, step: 0.05, group: "field" },
	spacingOriginX: { kind: "number", default: null, min: 0, max: 1, step: 0.01, group: "field" },
	spacingOriginY: { kind: "number", default: null, min: 0, max: 1, step: 0.01, group: "field" },
	angle: { kind: "number", default: -25, group: "field" },
	strength: { kind: "number", default: 65, min: 0, max: 100, group: "field" },
	wavelength: { kind: "number", default: 340, min: 1, group: "field" },
	speed: { kind: "number", default: 0.35, min: 0, step: 0.05, group: "field" },
	originX: { kind: "number", default: 0.57, min: 0, max: 1, step: 0.01, group: "field" },
	originY: { kind: "number", default: 0.52, min: 0, max: 1, step: 0.01, group: "field" },
	colour: { kind: "colour", default: "white", group: "style" },
	background: { kind: "colour", default: "black", group: "style" },
	time: { kind: "number", default: 0, group: "field" },
};

export const inputs = Object.fromEntries(Object.entries(schema).map(([name, field]) => [name, { kind: field.kind }]));
export const outputs = { marks: { kind: "marks" } };

export const transform = (wired, data) => {
	const inputs = { ...data, ...wired };
	const values = { ...inputs, mode: "flow" };
	const phase = inputs.time * inputs.speed * 2;
	const lines = cells(values).map((cell) => {
		const { rotation, weight } = field2D(cell, values, phase);
		return lineGlyph({ ...cell, rotation, length: inputs.length, colour: inputs.colour, strokeWeight: weight, taper: inputs.taper });
	});
	const backdrop = inputs.background == null ? [] : [{ type: "rect", x: 0, y: 0, width: inputs.width, height: inputs.height, fill: inputs.background, stroke: null }];
	return { marks: [...backdrop, ...lines] };
};

export const handle = (inputs, data) => swirlHandle({ ...data, ...inputs, mode: "flow" });
