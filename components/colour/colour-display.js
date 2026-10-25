// The colour's Display: an HSL picker over a row of swatches. The square and the preview under it
// and the H, S and L sliders show the colour the node outputs, wired inputs and all; a wired
// value can't be dragged. Dragging shows live and is one edit when it ends; the swatch buttons
// take, keep (+) or drop (-) colours.

import h from "solid-js/h";
import { hslToRgb, parseColour, rgbToHsl, toHex } from "../../core/colour.js";

const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));

export function ColourDisplay({ data, result, editFields, edit }) {
	const wired = () => result()?.wired ?? [];
	const free = (field) => !wired().includes(field);
	// The values the node evaluated with, which are its fields where nothing is wired in.
	const hsl = () => {
		const inputs = result()?.inputs ?? data();
		return { h: clamp(Number(inputs.h) || 0, 0, 360), s: clamp(Number(inputs.s) || 0, 0, 100), l: clamp(Number(inputs.l) || 0, 0, 100) };
	};
	const hex = () => toHex(hslToRgb(hsl()));
	// Only the fields that aren't wired: a wired one would not show the edit.
	const editFree = (fields, live) => {
		const kept = Object.fromEntries(Object.entries(fields).filter(([field]) => free(field)));
		if (Object.keys(kept).length) editFields(kept, live);
	};
	const swatches = () => data().swatches ?? [];
	// The swatch holding the colour now, the one - would drop.
	const current = () => swatches().indexOf(hex());

	let square;
	const place = (event) => {
		const box = square.getBoundingClientRect();
		return { h: clamp((event.clientX - box.left) / box.width, 0, 1) * 360, s: (1 - clamp((event.clientY - box.top) / box.height, 0, 1)) * 100 };
	};
	let gesturing = false;
	const onDown = (event) => {
		event.preventDefault();
		square.setPointerCapture(event.pointerId);
		gesturing = true;
		editFree(place(event), true);
	};
	const onMove = (event) => gesturing && square.hasPointerCapture(event.pointerId) && editFree(place(event), true);
	const onUp = (event) => {
		if (!gesturing) return;
		gesturing = false;
		editFree(place(event), false);
	};

	const take = (swatch) => {
		const { h: hue, s, l } = rgbToHsl(parseColour(swatch) ?? { r: 0, g: 0, b: 0 });
		// A grey has no hue of its own: keep the one showing.
		editFree({ h: s === 0 ? hsl().h : hue, s, l }, false);
	};

	// The typed hex, with or without its #. Anything that is not a colour puts the shown one back.
	const typed = (event) => {
		const input = event.target;
		const text = input.value.trim();
		if (parseColour(/^[0-9a-f]{3,8}$/i.test(text) ? `#${text}` : text)) take(/^[0-9a-f]{3,8}$/i.test(text) ? `#${text}` : text);
		input.value = hex();
	};

	square = h("div.colour-square.colour-display-square", {
		style: () => {
			const light = Math.round(hsl().l);
			const rainbow = [0, 60, 120, 180, 240, 300, 360].map((hue) => `hsl(${hue} 100% ${light}%)`).join(", ");
			return { background: `linear-gradient(to bottom, hsl(0 0% ${light}% / 0), hsl(0 0% ${light}%)), linear-gradient(to right, ${rainbow})` };
		},
		onPointerDown: onDown,
		onPointerMove: onMove,
		onPointerUp: onUp,
		onPointerCancel: onUp,
	}, [
		h("div.colour-cursor", { style: () => ({ left: `${(hsl().h / 360) * 100}%`, top: `${(1 - hsl().s / 100) * 100}%`, background: hex() }) }),
	])();

	// One slider per field, its track the colours it runs through with the other two held.
	const slider = (field, max, track) =>
		h("label.colour-display-slider", [
			h("span", field.toUpperCase()),
			h("input", {
				type: "range",
				min: 0,
				max,
				step: 1,
				value: () => Math.round(hsl()[field]),
				disabled: () => !free(field),
				style: () => ({ background: track(hsl()) }),
				onInput: (event) => edit(field, Number(event.target.value), true),
				onChange: (event) => edit(field, Number(event.target.value), false),
			}),
			h("output", () => Math.round(hsl()[field])),
		]);
	const hues = ({ s, l }) => `linear-gradient(to right, ${[0, 60, 120, 180, 240, 300, 360].map((hue) => `hsl(${hue} ${s}% ${l}%)`).join(", ")})`;

	return h("div.colour-display", [
		h("div.colour-display-picker", [square, h("div.colour-display-preview", { style: () => ({ background: hex() }) })]),
		slider("h", 360, hues),
		slider("s", 100, ({ h: hue, l }) => `linear-gradient(to right, hsl(${hue} 0% ${l}%), hsl(${hue} 100% ${l}%))`),
		slider("l", 100, ({ h: hue, s }) => `linear-gradient(to right, #000, hsl(${hue} ${s}% 50%), #fff)`),
		h("div.colour-display-readout", [h("input.colour-hex", { type: "text", spellcheck: false, value: hex, onChange: typed, onKeyDown: (event) => event.key === "Enter" && event.target.blur() })]),
		h("div.colour-swatches", [
			() =>
				swatches().map((swatch, i) =>
					h("button.colour-swatch", {
						type: "button",
						title: swatch,
						classList: { active: current() === i },
						style: { background: swatch },
						onClick: () => take(swatch),
					})
				),
			h("button.colour-swatch-add", { type: "button", title: "Keep this colour", disabled: () => current() !== -1, onClick: () => edit("swatches", [...swatches(), hex()], false) }, "+"),
			h("button.colour-swatch-remove", { type: "button", title: "Drop this swatch", disabled: () => current() === -1, onClick: () => edit("swatches", swatches().filter((_, i) => i !== current()), false) }, "−"),
		]),
	]);
}
