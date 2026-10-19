// The colour's Display: an HSL picker over a row of swatches. Dragging the square or the lightness
// slider shows live and is one edit when it ends; the swatch buttons take, keep (+) or drop (-) colours.

import h from "solid-js/h";
import { hslToRgb, parseColour, rgbToHsl, toHex } from "../../core/colour.js";

const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));

export function ColourDisplay({ data, editFields, edit }) {
	const hex = () => toHex(hslToRgb(data()));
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
		editFields(place(event), true);
	};
	const onMove = (event) => gesturing && square.hasPointerCapture(event.pointerId) && editFields(place(event), true);
	const onUp = (event) => {
		if (!gesturing) return;
		gesturing = false;
		editFields(place(event), false);
	};

	const take = (swatch) => {
		const { h: hue, s, l } = rgbToHsl(parseColour(swatch) ?? { r: 0, g: 0, b: 0 });
		// A grey has no hue of its own: keep the one showing.
		editFields({ h: s === 0 ? data().h : hue, s, l }, false);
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
			const light = Math.round(data().l);
			const rainbow = [0, 60, 120, 180, 240, 300, 360].map((hue) => `hsl(${hue} 100% ${light}%)`).join(", ");
			return { background: `linear-gradient(to bottom, hsl(0 0% ${light}% / 0), hsl(0 0% ${light}%)), linear-gradient(to right, ${rainbow})` };
		},
		onPointerDown: onDown,
		onPointerMove: onMove,
		onPointerUp: onUp,
		onPointerCancel: onUp,
	}, [
		h("div.colour-cursor", { style: () => ({ left: `${(data().h / 360) * 100}%`, top: `${(1 - data().s / 100) * 100}%`, background: hex() }) }),
	])();

	const lightness = h("input.colour-lightness", {
		type: "range",
		min: 0,
		max: 100,
		step: 1,
		value: () => data().l,
		style: () => ({ background: `linear-gradient(to right, #000, hsl(${data().h} ${data().s}% 50%), #fff)` }),
		onInput: (event) => edit("l", Number(event.target.value), true),
		onChange: (event) => edit("l", Number(event.target.value), false),
	});

	return h("div.colour-display", [
		square,
		lightness,
		h("div.colour-display-readout", [h("span.colour-display-preview", { style: () => ({ background: hex() }) }), h("input.colour-hex", { type: "text", spellcheck: false, value: hex, onChange: typed, onKeyDown: (event) => event.key === "Enter" && event.target.blur() })]),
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
