// The Transform group's layout in the Inspector: x and y side by side, then width and height, each
// a number with its letter inside the field before the value instead of a label beside it.

import h from "solid-js/h";
import { control } from "./controls.js";

// A number with a letter before it, styled like typography.js's icon-prefixed fields.
const lettered = (letter) => (field, value, edit) =>
	h("label.prefixed", h("span.glyph.prefix-letter", { "aria-hidden": "true" }, letter), control(field, value, edit));

export const transform = [
	{ name: "x", control: lettered("X"), text: true },
	{ name: "y", control: lettered("Y"), text: true },
	{ name: "width", control: lettered("W"), text: true },
	{ name: "height", control: lettered("H"), text: true },
];
