// A colour picked on its node, offered to other nodes. Its Display (colour-display.js) is the colour
// picker (app/colour-picker.js: a square, hue and alpha sliders, the hex) over a row of swatches:
// click one to take its colour, + keeps the current colour as a swatch, - drops it again.
//   h, s, l    hue 0-360, saturation and lightness 0-100
//   a          alpha 0-100 (100 is opaque)
//   swatches   the kept colours, as "#rrggbb" or "#rrggbbaa"
// It outputs the colour as "#rrggbb", or "#rrggbbaa" when it is not opaque.

import { loadDisplay } from "../../core/display.js";
import { hslToRgb, toHex } from "../../core/colour.js";

export const id = "colour";
export const icon = "./colour.svg";
export const display = await loadDisplay(() => import("./colour-display.js"), "ColourDisplay");

export const schema = {
	h: { kind: "number", default: 210, min: 0, max: 360, hidden: true },
	s: { kind: "number", default: 70, min: 0, max: 100, hidden: true },
	l: { kind: "number", default: 50, min: 0, max: 100, hidden: true },
	a: { kind: "number", default: 100, min: 0, max: 100, hidden: true },
	swatches: { kind: "array", default: ["#000000", "#ffffff", "#e63946", "#f4a261", "#e9c46a", "#2a9d8f", "#264653"], hidden: true },
};

export const inputs = {
	h: { kind: "number" },
	s: { kind: "number" },
	l: { kind: "number" },
	a: { kind: "number" },
};

export const outputs = { colour: { kind: "colour" } };

export const transform = ({ h, s, l, a }) => ({ colour: toHex({ ...hslToRgb({ h, s, l }), a: Math.min(100, Math.max(0, Number(a ?? 100) || 0)) / 100 }) });
