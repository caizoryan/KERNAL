// The Typography group's layout in the Inspector: the family across the full width, weight and size
// side by side, line height and letter spacing under small labels with an icon in the field, and
// alignment as a row of icon buttons. Each slot names one field; the Inspector places that field's
// rows (its Control, or its chip when wired) in the slot, and lists the group's other fields below as usual.
// A slot's `control` replaces the field kind's Control; `text` says it takes typed text, so `@` typed in it opens the search.

import h from "solid-js/h";
import { control } from "./controls.js";
import { ALIGN, CHEVRON, LETTER_SPACING, LINE_HEIGHT } from "./glyph.js";

const WEIGHTS = { 100: "Thin", 200: "Extra Light", 300: "Light", 400: "Regular", 500: "Medium", 600: "Semi Bold", 700: "Bold", 800: "Extra Bold", 900: "Black" };
const SIZES = [6, 8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 32, 36, 48, 64, 72, 96];

// A weight by name; a field defaulting to null offers Auto (the font's own).
function weight(field, value, edit) {
	const options = [...(field.default === null ? [["", "Auto"]] : []), ...Object.entries(WEIGHTS)];
	return h(
		"label.select",
		h(
			"select",
			{ onChange: (event) => edit(event.target.value === "" ? null : Number(event.target.value)) },
			options.map(([option, name]) => h("option", { value: option, selected: () => String(value() ?? "") === option }, name))
		),
		CHEVRON()
	);
}

// A number with an icon before it; empty reads "Auto" when the field defaults to null.
const prefixed = (icon) => (field, value, edit) =>
	h("label.prefixed", icon(), control({ ...field, placeholder: field.default === null ? "Auto" : undefined }, value, edit));

// The size as a number, beside a menu of common sizes.
function size(field, value, edit) {
	return h(
		"div.size",
		control(field, value, edit),
		h(
			"label.size-presets",
			{ title: "Common sizes" },
			h(
				"select",
				{ onChange: (event) => (edit(Number(event.target.value)), (event.target.value = "")) },
				h("option", { value: "", hidden: true }),
				SIZES.map((option) => h("option", { value: option }, option))
			),
			CHEVRON()
		)
	);
}

// One icon button per option, the current one pressed.
function align(field, value, edit) {
	return h(
		"div.segmented",
		{ role: "radiogroup" },
		field.options.map((option) =>
			h(
				"button",
				{
					type: "button",
					role: "radio",
					title: `Align ${option}`,
					"aria-checked": () => String(value() === option),
					classList: () => ({ pressed: value() === option }),
					onClick: () => value() !== option && edit(option),
				},
				ALIGN[option]?.() ?? option
			)
		)
	);
}

export const typography = [
	{ name: "text", wide: true, text: true },
	{ name: "fontFamily", wide: true, text: true },
	{ name: "weight", control: weight },
	{ name: "fontSize", control: size, text: true },
	{ name: "leading", label: "Line height", control: prefixed(LINE_HEIGHT), text: true },
	{ name: "letterSpacing", label: "Letter spacing", control: prefixed(LETTER_SPACING), text: true },
	{ name: "align", label: "Alignment", control: align },
];
