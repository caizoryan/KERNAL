// The colour's Display: the colour picker (app/colour-picker.js) over a row of swatches. The picker
// shows the colour the node outputs, wired inputs and all; a wired field takes no edit. Dragging
// shows live and is one edit when it ends; the swatch buttons take, keep (+) or drop (-) colours.

import h from "solid-js/h";
import { createEffect } from "solid-js";
import { colourPicker, checkered, resolve } from "/app/colour-picker.js";
import { hslToHsv, hslToRgb, hsvToHsl, rgbToHsl, toHex } from "../../core/colour.js";

const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
const round = (value) => Number(value.toFixed(2));

export function ColourDisplay({ data, result, editFields, edit }) {
	const wired = () => result()?.wired ?? [];
	const free = (field) => !wired().includes(field);
	// The values the node evaluated with, which are its fields where nothing is wired in.
	const hsla = () => {
		const inputs = result()?.inputs ?? data();
		const number = (value, fallback, max) => clamp(Number(value ?? fallback) || 0, 0, max);
		return { h: number(inputs.h, 0, 360), s: number(inputs.s, 0, 100), l: number(inputs.l, 0, 100), a: number(inputs.a, 100, 100) };
	};
	const hex = () => {
		const { h: hue, s, l, a } = hsla();
		return toHex({ ...hslToRgb({ h: hue, s, l }), a: a / 100 });
	};
	// Only the fields that aren't wired: a wired one would not show the edit.
	const editFree = (fields, live) => {
		const kept = Object.fromEntries(Object.entries(fields).filter(([field]) => free(field)));
		if (Object.keys(kept).length) editFields(kept, live);
	};
	const swatches = () => data().swatches ?? [];
	// The swatch holding the colour now, the one - would drop.
	const current = () => swatches().indexOf(hex());

	const picker = colourPicker({
		value: hex,
		hsva: () => {
			const { a, ...hsl } = hsla();
			return { ...hslToHsv(hsl), a: a / 100 };
		},
		edit: (_hex, live, { hsv, a }) => {
			const { h: hue, s, l } = hsvToHsl(hsv);
			editFree({ h: round(hue), s: round(s), l: round(l), a: round(a * 100) }, live);
		},
	});
	createEffect(() => {
		hsla();
		picker.sync();
	});

	const take = (swatch) => {
		const colour = resolve(swatch) ?? { r: 0, g: 0, b: 0, a: 1 };
		const { h: hue, s, l } = rgbToHsl(colour);
		// A grey has no hue of its own: keep the one showing.
		editFree({ h: s === 0 ? hsla().h : round(hue), s: round(s), l: round(l), a: round((colour.a ?? 1) * 100) }, false);
	};

	return h("div.colour-display", [
		picker.element,
		h("div.colour-swatches", [
			() =>
				swatches().map((swatch, i) =>
					h("button.colour-swatch", {
						type: "button",
						title: swatch,
						classList: { active: current() === i },
						style: { background: checkered(swatch) },
						onClick: () => take(swatch),
					})
				),
			h("button.colour-swatch-add", { type: "button", title: "Keep this colour", disabled: () => current() !== -1, onClick: () => edit("swatches", [...swatches(), hex()], false) }, "+"),
			h("button.colour-swatch-remove", { type: "button", title: "Drop this swatch", disabled: () => current() === -1, onClick: () => edit("swatches", swatches().filter((_, i) => i !== current()), false) }, "−"),
		]),
	]);
}
