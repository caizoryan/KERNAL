// Colour to HSL: a colour taken apart into its hue (0-360), saturation and lightness (0-100), so
// one colour can drive another's h, s or l. A colour it can't read gives nothing out.

import { parseColour, rgbToHsl } from "../core/colour.js";

export const id = "colour-hsl";
export const icon = "./colour/colour.svg";

export const schema = { colour: { kind: "colour", default: "#000000" } };

export const inputs = { colour: { kind: "colour" } };

export const outputs = {
	h: { kind: "number" },
	s: { kind: "number" },
	l: { kind: "number" },
};

export const transform = ({ colour }) => {
	const rgb = parseColour(colour);
	return rgb ? rgbToHsl(rgb) : {};
};
