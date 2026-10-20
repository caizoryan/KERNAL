// A colour picked on its node, offered to other nodes. Its Display (colour-display.js) is an HSL
// picker (hue across and saturation up on a square, a slider for lightness) over a row of swatches:
// click one to take its colour, + keeps the current colour as a swatch, - drops it again.
//   h, s, l    hue 0-360, saturation and lightness 0-100
//   swatches   the kept colours, as "#rrggbb"
// It outputs the colour as "#rrggbb". Alpha is not kept.

import { loadDisplay } from "../../core/display.js";
import { hslToRgb, toHex } from "../../core/colour.js";

export const id = "colour";
export const icon = "./colour.svg";
export const display = await loadDisplay(() => import("./colour-display.js"), "ColourDisplay");

export const schema = {
	h: { kind: "number", default: 210, min: 0, max: 360, hidden: true },
	s: { kind: "number", default: 70, min: 0, max: 100, hidden: true },
	l: { kind: "number", default: 50, min: 0, max: 100, hidden: true },
	swatches: { kind: "array", default: ["#000000", "#ffffff", "#e63946", "#f4a261", "#e9c46a", "#2a9d8f", "#264653"], hidden: true },
};

export const inputs = {
	h: { kind: "number" },
	s: { kind: "number" },
	l: { kind: "number" },
};

export const outputs = { colour: { kind: "colour" } };

export const transform = ({ h, s, l }) => ({ colour: toHex(hslToRgb({ h, s, l })) });
