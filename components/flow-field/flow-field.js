import { cells, field2D } from "../swirl/field.js";
import { lineGlyph } from "../swirl/line-glyph.js";
import { swirlHandle } from "../swirl/swirl-handle.js";

// A two-dimensional flow field: the swirl's flow maths with a fixed line glyph. It has no marks
// input; colour and background remain separate so either can be wired independently.
export const id = "flow-field";
export const icon = "../swirl/swirl.svg";

export const schema = {
	width: { kind: "number", default: 500, min: 1 },
	height: { kind: "number", default: 500, min: 1 },
	stroke: { kind: "number", default: 1.4, min: 0, step: 0.1 },
	difference: { kind: "number", default: 1.2, min: 0, step: 0.1 },
	length: { kind: "number", default: 22, min: 0 },
	taper: { kind: "number", default: 0, min: 0, max: 100 },
	spacing: { kind: "number", default: 34, min: 1 },
	spacingDiff: { kind: "number", default: 0, min: -3, max: 3, step: 0.05 },
	spacingOriginX: { kind: "number", default: null, min: 0, max: 1, step: 0.01 },
	spacingOriginY: { kind: "number", default: null, min: 0, max: 1, step: 0.01 },
	angle: { kind: "number", default: -25 },
	strength: { kind: "number", default: 65, min: 0, max: 100 },
	wavelength: { kind: "number", default: 340, min: 1 },
	speed: { kind: "number", default: 0.35, min: 0, step: 0.05 },
	originX: { kind: "number", default: 0.57, min: 0, max: 1, step: 0.01 },
	originY: { kind: "number", default: 0.52, min: 0, max: 1, step: 0.01 },
	colour: { kind: "colour", default: "white" },
	background: { kind: "colour", default: "black" },
	time: { kind: "number", default: 0 },
};

export const inputs = Object.fromEntries(Object.entries(schema).map(([name, field]) => [name, { kind: field.kind }]));
export const outputs = { marks: { kind: "marks" }, handle: { kind: "handle" } };

export const transform = (inputs) => {
	const values = { ...inputs, mode: "flow" };
	const phase = inputs.time * inputs.speed * 2;
	const lines = cells(values).map((cell) => {
		const { rotation, weight } = field2D(cell, values, phase);
		return lineGlyph({ ...cell, rotation, length: inputs.length, colour: inputs.colour, strokeWeight: weight, taper: inputs.taper });
	});
	const backdrop = inputs.background == null ? [] : [{ type: "rect", x: 0, y: 0, width: inputs.width, height: inputs.height, fill: inputs.background, stroke: null }];
	return { marks: [...backdrop, ...lines], handle: swirlHandle(values) };
};
