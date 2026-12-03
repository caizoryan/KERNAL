// A colour picked on its node, offered to other nodes. Its Display is the colour picker (@lp/sdk/colour-picker.js: a
// square, hue and alpha sliders, the colour typed in) over a row of swatches: click one to take its colour, + keeps the
// current colour as a swatch, − drops it again. A wired field takes no edit.
//   h, s, l    hue 0-360, saturation and lightness 0-100
//   a          alpha 0-100 (100 is opaque)
//   swatches   the kept colours, as "#rrggbb" or "#rrggbbaa"
// It outputs the colour as "#rrggbb", or "#rrggbbaa" when it is not opaque.
import { hslToHsv, hslToRgb, hsvToHsl, rgbToHsl, toHex } from "@lp/sdk/colour.js";
import { checkered, colourPicker, resolveColour } from "@lp/sdk/colour-picker.js";
import { inputsOf } from "@lp/sdk/schema.js";

export const icon = "./colour.svg";
export const schema = {
	h: { kind: "number", default: 210, min: 0, max: 360 },
	s: { kind: "number", default: 70, min: 0, max: 100 },
	l: { kind: "number", default: 50, min: 0, max: 100 },
	a: { kind: "number", default: 100, min: 0, max: 100 },
	swatches: { kind: "array", default: ["#000000", "#ffffff", "#e63946", "#f4a261", "#e9c46a", "#2a9d8f", "#264653"], hidden: true, input: false },
};
export const inputs = inputsOf(schema);
export const outputs = { colour: { kind: "colour" } };
export function transform(inputs, data) {
	const { h, s, l, a } = { ...data, ...inputs };
	return { colour: toHex({ ...hslToRgb({ h, s, l }), a: a / 100 }) };
}

export const width = 220;
export const displayHeight = 292;

const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
const round = (value) => Number(value.toFixed(2));

export function display({ inputs, wired, track, preview, commit, edit }) {
	const hsla = () => {
		const fields = inputs();
		const number = (value, fallback, max) => clamp(Number(value ?? fallback) || 0, 0, max);
		return { h: number(fields.h, 0, 360), s: number(fields.s, 0, 100), l: number(fields.l, 0, 100), a: number(fields.a, 100, 100) };
	};
	const hex = () => {
		const { h, s, l, a } = hsla();
		return toHex({ ...hslToRgb({ h, s, l }), a: a / 100 });
	};
	// Only the fields that aren't wired: a wired one would not show the edit.
	const editFree = (fields, live) => {
		const kept = Object.fromEntries(Object.entries(fields).filter(([field]) => !wired().includes(field)));
		if (Object.keys(kept).length) (live ? preview : commit)(kept);
	};
	const picker = colourPicker({
		value: hex,
		hsva: () => {
			const { a, ...hsl } = hsla();
			return { ...hslToHsv(hsl), a: a / 100 };
		},
		edit: (_hex, live, { hsv, a }) => {
			const { h, s, l } = hsvToHsl(hsv);
			editFree({ h: round(h), s: round(s), l: round(l), a: round(a * 100) }, live);
		},
	});
	const take = (swatch) => {
		const colour = resolveColour(swatch) ?? { r: 0, g: 0, b: 0, a: 1 };
		const { h, s, l } = rgbToHsl(colour);
		// A grey has no hue of its own: keep the one showing.
		editFree({ h: s === 0 ? hsla().h : round(h), s: round(s), l: round(l), a: round((colour.a ?? 1) * 100) }, false);
	};
	const button = (className, title, text) => Object.assign(document.createElement("button"), { type: "button", className, title, ariaLabel: title, textContent: text });
	const swatches = document.createElement("div");
	swatches.className = "colour-swatches";
	const add = button("colour-swatch-add", "Keep this colour", "+");
	const drop = button("colour-swatch-remove", "Drop this swatch", "−");
	const root = document.createElement("div");
	root.className = "colour-display";
	root.append(picker.element, swatches);
	track(() => {
		hsla();
		picker.sync();
		picker.element.classList.toggle("is-wired", ["h", "s", "l", "a"].every((field) => wired().includes(field)));
	});
	track(() => {
		const kept = inputs().swatches ?? [];
		const current = kept.indexOf(hex());
		swatches.replaceChildren(
			...kept.map((swatch, i) => {
				const element = button(`colour-swatch${i === current ? " active" : ""}`, swatch, "");
				element.style.background = checkered(swatch);
				element.addEventListener("click", () => take(swatch));
				return element;
			}),
			add,
			drop,
		);
		add.disabled = current !== -1;
		drop.disabled = current === -1;
		add.onclick = () => edit({ swatches: [...kept, hex()] }, "keep swatch");
		drop.onclick = () => edit({ swatches: kept.filter((_, i) => i !== current) }, "drop swatch");
	});
	return root;
}
