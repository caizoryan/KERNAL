// The colour picker that component Displays share (v1's app/colour-picker.js, as plain DOM). From the top:
//
//   a square, saturation across and value (brightness) up, at the hue below
//   an eyedropper (where the browser has one) beside two sliders: hue, then alpha over a checkerboard
//   a format (Hex, RGB or HSL), the colour typed in that format, and the alpha as a percentage
//
// Like every Control it shows a value and emits edits: live while a drag runs, one final edit when it ends.
// A colour is emitted as "#rrggbb", or "#rrggbbaa" when it is not opaque. Styled by app/styles/editor.css.

import { hsvToRgb, parseColour, parseTyped, rgbToHsl, rgbToHsv, toHex } from "./colour.js";
import { parseGradient } from "./gradient.js";

const THUMB = 6; // half a slider thumb: its centre stays this far inside each end of the track
const FORMATS = ["Hex", "RGB", "HSL"];
const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
const round = (value, places = 2) => Number(value.toFixed(places));

// Any CSS colour as { r, g, b, a }: our own parser first, then the browser (names, color-mix, ...).
export function resolveColour(text) {
	const own = parseTyped(text);
	if (own || typeof text !== "string" || !text.trim()) return own;
	const context = document.createElement("canvas").getContext("2d");
	context.fillStyle = "#000001";
	context.fillStyle = text;
	const first = context.fillStyle;
	context.fillStyle = "#000002";
	context.fillStyle = text;
	return first === context.fillStyle ? parseColour(first) : null; // unchanged by an invalid value: not a colour
}

// A colour over the checkerboard that shows its transparency, as a CSS background.
export const checkered = (colour) => `linear-gradient(${colour}, ${colour}), var(--checker)`;

const hexDigits = (rgb) => toHex({ ...rgb, a: 1 }).slice(1).toUpperCase();
const percent = (a) => String(Math.round(a * 100));
const make = (tag, className, props = {}) => Object.assign(document.createElement(tag), className ? { className } : {}, props);

// Drags on `element` report where they are as fractions of its box (0–1 across and down), `inset` pixels in from each
// end: live while moving, and once more, final, on release.
function draggable(element, at, inset = 0) {
	let dragging = false;
	const fractions = (event) => {
		const box = element.getBoundingClientRect();
		const along = (point, start, size) => clamp((point - start - inset) / (size - 2 * inset), 0, 1);
		return [along(event.clientX, box.left, box.width), along(event.clientY, box.top, box.height)];
	};
	element.addEventListener("pointerdown", (event) => {
		if (event.button !== 0 || element.closest(".is-wired")) return;
		event.preventDefault();
		event.stopPropagation(); // the press belongs to the picker, not the Board
		try {
			element.setPointerCapture(event.pointerId);
		} catch {}
		dragging = true;
		at(...fractions(event), true);
	});
	element.addEventListener("pointermove", (event) => dragging && at(...fractions(event), true));
	const release = (event) => {
		if (!dragging) return;
		dragging = false;
		at(...fractions(event), false);
	};
	element.addEventListener("pointerup", release);
	element.addEventListener("pointercancel", release);
}

// Typing in a field is not a Board shortcut; Enter sets it.
export function fieldKeys(input) {
	input.addEventListener("keydown", (event) => {
		event.stopPropagation();
		if (event.key === "Enter") input.blur();
	});
}

const EYEDROPPER = `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M10.2 2.6a1.7 1.7 0 0 1 2.4 0l.8.8a1.7 1.7 0 0 1 0 2.4l-1.5 1.5.6.6-1 1-4.3-4.3 1-1 .6.6z"/><path d="M8.2 5.6 3.4 10.4a1.2 1.2 0 0 0-.3.6L2.6 13.4l2.4-.5a1.2 1.2 0 0 0 .6-.3l4.8-4.8"/></svg>`;

// The picker. `value()` is the colour shown (any CSS colour, or null; a gradient shows its first stop); `edit(hex, live,
// { hsv, a })` is called with every change. `hsva()`, when given, says the colour exactly as { h, s, v, a }, so a hue
// survives a grey and a saturation black (the colour component keeps its colour as fields).
// Returns { element, sync }: call sync() when value() (or hsva()) may have changed.
export function colourPicker({ value, edit, hsva }) {
	let hsv = { h: 0, s: 0, v: 0 };
	let a = 1;
	let format = "Hex";
	let last; // the value last shown or emitted: an unchanged value() is not taken in again

	const rgb = () => hsvToRgb(hsv);
	const hex = () => toHex({ ...rgb(), a });

	// Takes in a colour from outside, keeping the hue where it has none (a grey) and the saturation where it has none
	// either (black).
	const adopt = (colour) => {
		const next = rgbToHsv(colour);
		hsv = { h: next.s === 0 || next.v === 0 ? hsv.h : next.h, s: next.v === 0 ? hsv.s : next.s, v: next.v };
		a = colour.a ?? 1;
	};
	const emit = (live) => {
		last = hex();
		edit(last, live, { hsv: { ...hsv }, a });
		draw();
	};

	// ---- the square
	const square = make("div", "colour-picker-square");
	const knob = make("div", "colour-picker-knob");
	square.append(knob);
	draggable(square, (across, down, live) => {
		hsv = { ...hsv, s: round(across * 100), v: round((1 - down) * 100) };
		emit(live);
	});

	// ---- eyedropper, hue and alpha
	const tools = make("div", "colour-picker-tools");
	if ("EyeDropper" in globalThis) {
		const dropper = make("button", "colour-picker-eyedropper", { type: "button", title: "Pick a colour from the screen", innerHTML: EYEDROPPER });
		dropper.addEventListener("click", async () => {
			try {
				const { sRGBHex } = await new globalThis.EyeDropper().open();
				const picked = resolveColour(sRGBHex);
				if (!picked) return;
				adopt({ ...picked, a });
				emit(false);
			} catch {} // cancelled with esc
		});
		tools.append(dropper);
	}
	const hueTrack = make("div", "colour-picker-track colour-picker-hue");
	const hueThumb = make("div", "colour-picker-thumb");
	hueTrack.append(hueThumb);
	draggable(hueTrack, (across, _down, live) => {
		hsv = { ...hsv, h: round(across * 360) };
		emit(live);
	}, THUMB);
	const alphaTrack = make("div", "colour-picker-track colour-picker-alpha");
	const alphaFill = make("div", "colour-picker-alpha-fill");
	const alphaThumb = make("div", "colour-picker-thumb");
	alphaTrack.append(alphaFill, alphaThumb);
	draggable(alphaTrack, (across, _down, live) => {
		a = round(across, 3);
		emit(live);
	}, THUMB);
	const sliders = make("div", "colour-picker-sliders");
	sliders.append(hueTrack, alphaTrack);
	tools.append(sliders);

	// ---- format, text and alpha
	const readout = make("div", "colour-picker-readout");
	const formatSelect = make("select", "colour-picker-format", { title: "Colour format" });
	for (const name of FORMATS) formatSelect.append(make("option", "", { value: name, textContent: name }));
	formatSelect.addEventListener("change", () => {
		format = formatSelect.value;
		draw(true);
	});
	const text = make("input", "colour-picker-text", { type: "text", spellcheck: false, autocomplete: "off", ariaLabel: "Colour" });
	text.addEventListener("change", () => {
		const raw = text.value.trim();
		const read = format === "RGB" && /^[\d.]+[\s,]+[\d.]+[\s,]+[\d.]+$/.test(raw) ? parseColour(`rgb(${raw})`)
			: format === "HSL" && /^[\d.]+[\s,]+[\d.]+%?[\s,]+[\d.]+%?$/.test(raw) ? parseColour(`hsl(${raw})`)
			: resolveColour(raw);
		if (!read) return draw(true);
		// The alpha stays as it is unless the typed colour says one of its own.
		adopt({ ...read, a: read.a < 1 ? read.a : a });
		emit(false);
	});
	const alphaInput = make("input", "colour-picker-alpha-input", { type: "text", inputMode: "numeric", spellcheck: false, title: "Opacity", ariaLabel: "Opacity" });
	alphaInput.addEventListener("change", () => {
		const next = parseFloat(alphaInput.value);
		if (!Number.isFinite(next)) return draw(true);
		a = clamp(next, 0, 100) / 100;
		emit(false);
	});
	fieldKeys(text);
	fieldKeys(alphaInput);
	const alphaBox = make("label", "colour-picker-alpha-box");
	alphaBox.append(alphaInput, make("span", "colour-picker-unit", { textContent: "%" }));
	readout.append(formatSelect, text, alphaBox);

	const element = make("div", "colour-picker-body");
	element.append(square, tools, readout);

	// Everything shown is redrawn from hsv and a. `force` rewrites inputs even while focused.
	function draw(force = false) {
		const colour = rgb();
		const solid = toHex(colour);
		square.style.setProperty("--hue", `hsl(${hsv.h} 100% 50%)`);
		knob.style.left = `${hsv.s}%`;
		knob.style.top = `${100 - hsv.v}%`;
		knob.style.background = solid;
		const along = (fraction) => `calc(${THUMB}px + (100% - ${2 * THUMB}px) * ${fraction})`;
		hueThumb.style.left = along(hsv.h / 360);
		hueThumb.style.background = `hsl(${hsv.h} 100% 50%)`;
		alphaFill.style.background = `linear-gradient(to right, ${solid}00, ${solid})`;
		alphaThumb.style.left = along(a);
		alphaThumb.style.background = checkered(hex());
		formatSelect.value = format;
		const { h, s, l } = rgbToHsl(colour);
		if (force || document.activeElement !== text) {
			text.value = format === "Hex" ? hexDigits(colour) : format === "RGB" ? `${colour.r}, ${colour.g}, ${colour.b}` : `${Math.round(h)}, ${Math.round(s)}%, ${Math.round(l)}%`;
		}
		if (force || document.activeElement !== alphaInput) alphaInput.value = percent(a);
	}

	function sync() {
		if (hsva) {
			const next = hsva();
			const same = Math.abs(next.h - hsv.h) < 1e-3 && Math.abs(next.s - hsv.s) < 1e-3 && Math.abs(next.v - hsv.v) < 1e-3 && Math.abs(next.a - a) < 1e-4;
			if (!same) {
				hsv = { h: next.h, s: next.s, v: next.v };
				a = next.a;
			}
		} else {
			const current = value();
			if (current !== last) {
				const colour = resolveColour(parseGradient(current)?.stops[0].colour ?? current); // a gradient opens at its first stop
				if (colour) adopt(colour);
				last = current;
			}
		}
		draw();
	}

	sync();
	return { element, sync };
}
