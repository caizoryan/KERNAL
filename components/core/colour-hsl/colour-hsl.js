// Colour to HSL: a colour taken apart into its hue (0-360), saturation and lightness (0-100), so
// one colour can drive another's h, s or l. A colour it can't read gives nothing out.

import { inputsOf } from "@lp/sdk/schema.js";
import { parseColour, rgbToHsl } from "@lp/sdk/colour.js";

export const icon = "./colour-hsl.svg";

export const schema = { colour: { kind: "colour", default: "#000000" } };

export const inputs = inputsOf(schema);

export const outputs = {
	h: { kind: "number" },
	s: { kind: "number" },
	l: { kind: "number" },
};

export const transform = (inputs, data) => {
	const { colour } = { ...data, ...inputs };
	const rgb = parseColour(colour);
	return rgb ? rgbToHsl(rgb) : {};
};
