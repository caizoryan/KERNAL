// The colour picker, one for the Inspector and the colour component's Display. From the top:
//
//   a square, saturation across and value (brightness) up, at the hue below
//   an eyedropper (where the browser has one) beside two sliders: hue, then alpha over a checkerboard
//   a format (Hex, RGB or HSL), the colour typed in that format, and the alpha as a percentage
//
// colourPicker() builds it as plain DOM, so it can sit in a popover or a node. Like every Control it
// shows a value and emits edits: live while a drag runs, one final edit when it ends. A colour is
// emitted as "#rrggbb", or "#rrggbbaa" when it is not opaque.
//
// colourControl() is the Inspector's colour Control, as in Figma: a swatch, the hex beside it (typed
// with or without its #, set with Enter), and the alpha. Clicking the swatch floats a picker beside it
// (left of the Inspector), removed by a click anywhere else (or esc). An empty hex sets the colour to none (null).

import h from "solid-js/h";
import { createEffect, createMemo, onCleanup } from "solid-js";
import { hsvToRgb, parseColour, parseTyped, rgbToHsl, rgbToHsv, toHex } from "/core/colour.js";
import { parseGradient } from "/core/gradient.js";

const GAP = 12;
const THUMB = 6; // half a slider thumb: its centre stays this far inside each end of the track (style.css)
const FORMATS = ["Hex", "RGB", "HSL"];
const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
const round = (value, places = 2) => Number(value.toFixed(places));

// Any CSS colour as { r, g, b, a }: our own parser first, then the browser (names, color-mix, ...).
export function resolve(text) {
	const own = parseTyped(text);
	if (own || typeof text !== "string" || !text.trim()) return own;
	const ctx = globalThis.document.createElement("canvas").getContext("2d");
	ctx.fillStyle = "#000001";
	ctx.fillStyle = text;
	const first = ctx.fillStyle;
	ctx.fillStyle = "#000002";
	ctx.fillStyle = text;
	return first === ctx.fillStyle ? parseColour(first) : null; // unchanged by an invalid value: not a colour
}

// A colour over the checkerboard that shows its transparency, as a CSS background.
export const checkered = (colour) => `linear-gradient(${colour}, ${colour}), var(--checker)`;

const hexDigits = (rgb) => toHex({ ...rgb, a: 1 }).slice(1).toUpperCase();
const percent = (a) => String(Math.round(a * 100));

// Drags on `element` report where they are as fractions of its box (0–1 across and down), `inset`
// pixels in from each end: live while moving, and once more, final, on release.
function draggable(element, at, inset = 0) {
	let dragging = false;
	const fractions = (event) => {
		const box = element.getBoundingClientRect();
		const along = (at, start, size) => clamp((at - start - inset) / (size - 2 * inset), 0, 1);
		return [along(event.clientX, box.left, box.width), along(event.clientY, box.top, box.height)];
	};
	element.addEventListener("pointerdown", (event) => {
		if (event.button !== 0) return;
		event.preventDefault();
		element.setPointerCapture(event.pointerId);
		dragging = true;
		at(...fractions(event), true);
	});
	element.addEventListener("pointermove", (event) => dragging && element.hasPointerCapture(event.pointerId) && at(...fractions(event), true));
	const release = (event) => {
		if (!dragging) return;
		dragging = false;
		at(...fractions(event), false);
	};
	element.addEventListener("pointerup", release);
	element.addEventListener("pointercancel", release);
}

const EYEDROPPER = `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M10.2 2.6a1.7 1.7 0 0 1 2.4 0l.8.8a1.7 1.7 0 0 1 0 2.4l-1.5 1.5.6.6-1 1-4.3-4.3 1-1 .6.6z"/><path d="M8.2 5.6 3.4 10.4a1.2 1.2 0 0 0-.3.6L2.6 13.4l2.4-.5a1.2 1.2 0 0 0 .6-.3l4.8-4.8"/></svg>`;

// The picker. `value()` is the colour shown (any CSS colour, or null); `edit(hex, live, { hsv, a })`
// is called with every change. `hsva()`, when given, says the colour exactly as { h, s, v, a }, so a
// hue survives a grey and a saturation black (the colour component keeps its colour as fields).
// Returns { element, sync }: call sync() when value() (or hsva()) may have changed.
export function colourPicker({ value, edit, hsva }) {
	const doc = globalThis.document;
	const el = (tag, className, props = {}) => Object.assign(doc.createElement(tag), className ? { className } : {}, props);
	let hsv = { h: 0, s: 0, v: 0 };
	let a = 1;
	let format = "Hex";
	let last; // the value last shown or emitted: an unchanged value() is not taken in again

	const rgb = () => hsvToRgb(hsv);
	const hex = () => toHex({ ...rgb(), a });

	// Takes in a colour from outside, keeping the hue where it has none (a grey) and the saturation
	// where it has none either (black).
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
	const square = el("div", "colour-picker-square");
	const knob = el("div", "colour-picker-knob");
	square.append(knob);
	draggable(square, (across, down, live) => {
		hsv = { ...hsv, s: round(across * 100), v: round((1 - down) * 100) };
		emit(live);
	});

	// ---- eyedropper, hue and alpha
	const tools = el("div", "colour-picker-tools");
	if ("EyeDropper" in globalThis) {
		const dropper = el("button", "colour-picker-eyedropper", { type: "button", title: "Pick a colour from the screen", innerHTML: EYEDROPPER });
		dropper.addEventListener("click", async () => {
			try {
				const { sRGBHex } = await new globalThis.EyeDropper().open();
				const picked = resolve(sRGBHex);
				if (!picked) return;
				adopt({ ...picked, a });
				emit(false);
			} catch {} // cancelled with esc
		});
		tools.append(dropper);
	}
	const hueTrack = el("div", "colour-picker-track colour-picker-hue");
	const hueThumb = el("div", "colour-picker-thumb");
	hueTrack.append(hueThumb);
	draggable(hueTrack, (across, _down, live) => {
		hsv = { ...hsv, h: round(across * 360) };
		emit(live);
	}, THUMB);
	const alphaTrack = el("div", "colour-picker-track colour-picker-alpha");
	const alphaFill = el("div", "colour-picker-alpha-fill");
	const alphaThumb = el("div", "colour-picker-thumb");
	alphaTrack.append(alphaFill, alphaThumb);
	draggable(alphaTrack, (across, _down, live) => {
		a = round(across, 3);
		emit(live);
	}, THUMB);
	const sliders = el("div", "colour-picker-sliders");
	sliders.append(hueTrack, alphaTrack);
	tools.append(sliders);

	// ---- format, text and alpha
	const readout = el("div", "colour-picker-readout");
	const formatSelect = el("select", "colour-picker-format", { title: "Colour format" });
	for (const name of FORMATS) formatSelect.append(el("option", "", { value: name, textContent: name }));
	formatSelect.addEventListener("change", () => {
		format = formatSelect.value;
		draw();
	});
	const text = el("input", "colour-picker-text", { type: "text", spellcheck: false, autocomplete: "off" });
	const typed = () => {
		const raw = text.value.trim();
		const read = format === "RGB" && /^[\d.]+[\s,]+[\d.]+[\s,]+[\d.]+$/.test(raw) ? parseColour(`rgb(${raw})`)
			: format === "HSL" && /^[\d.]+[\s,]+[\d.]+%?[\s,]+[\d.]+%?$/.test(raw) ? parseColour(`hsl(${raw})`)
			: resolve(raw);
		if (!read) return draw(true);
		// The alpha stays as it is unless the typed colour says one of its own.
		adopt({ ...read, a: read.a < 1 ? read.a : a });
		emit(false);
	};
	text.addEventListener("change", typed);
	const alphaInput = el("input", "colour-picker-alpha-input", { type: "text", inputMode: "numeric", spellcheck: false, title: "Opacity" });
	alphaInput.addEventListener("change", () => {
		const next = parseFloat(alphaInput.value);
		if (!Number.isFinite(next)) return draw(true);
		a = clamp(next, 0, 100) / 100;
		emit(false);
	});
	for (const input of [text, alphaInput]) {
		input.addEventListener("keydown", (event) => {
			event.stopPropagation(); // typing is not a Board shortcut
			if (event.key === "Enter") input.blur();
		});
	}
	const alphaBox = el("label", "colour-picker-alpha-box");
	alphaBox.append(alphaInput, el("span", "colour-picker-unit", { textContent: "%" }));
	readout.append(formatSelect, text, alphaBox);

	const element = el("div", "colour-picker-body");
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
		const { h: hue, s, l } = rgbToHsl(colour);
		if (force || doc.activeElement !== text) {
			text.value = format === "Hex" ? hexDigits(colour) : format === "RGB" ? `${colour.r}, ${colour.g}, ${colour.b}` : `${Math.round(hue)}, ${Math.round(s)}%, ${Math.round(l)}%`;
		}
		if (force || doc.activeElement !== alphaInput) alphaInput.value = percent(a);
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
				const colour = resolve(parseGradient(current)?.stops[0].colour ?? current); // a gradient opens at its first stop
				if (colour) adopt(colour);
				last = current;
			}
		}
		draw();
	}

	sync();
	return { element, sync };
}

// The Inspector's colour Control.
export function colourControl(_field, value, edit) {
	let popover = null;
	const close = () => popover?.close();
	// A gradient (linear-gradient(...), radial-gradient(...)) is kept as typed: the swatch shows it,
	// the field holds its text, and the alpha is off. Picking a colour in the popover replaces it.
	const gradient = createMemo(() => (parseGradient(value()) ? value() : null));
	const colour = createMemo(() => (gradient() ? null : resolve(value())));
	const none = () => colour() == null && !gradient();

	const swatch = h("button.swatch", {
		type: "button",
		title: () => value() ?? "none",
		classList: () => ({ "swatch-none": none() }),
		style: () => ({ background: none() ? "transparent" : gradient() ? `${gradient()}, var(--checker)` : checkered(toHex(colour())) }),
		onClick: (event) => {
			if (popover) return close();
			popover = openPicker({ anchor: event.currentTarget, value, edit, onClose: () => (popover = null) });
		},
	})();

	const shownHex = () => (none() ? "" : gradient() ?? hexDigits(colour()));
	const shownAlpha = () => (none() || gradient() ? "" : percent(colour().a ?? 1));
	const keys = (event) => {
		event.stopPropagation(); // typing is not a Board shortcut
		if (event.key === "Enter") event.currentTarget.blur();
	};
	const hexInput = h("input.colour-control-hex", {
		type: "text",
		spellcheck: false,
		autocomplete: "off",
		placeholder: "none",
		value: shownHex,
		onKeyDown: keys,
		onChange: (event) => {
			const raw = event.currentTarget.value.trim();
			if (raw === "") return edit(null);
			if (parseGradient(raw)) return edit(raw);
			const read = resolve(raw);
			if (!read) return (event.currentTarget.value = shownHex());
			// A typed alpha (8 or 4 hex digits) wins; otherwise the alpha shown stays.
			edit(toHex({ ...read, a: read.a < 1 ? read.a : (colour()?.a ?? 1) }));
		},
	})();
	const alphaInput = h("input.colour-control-alpha", {
		type: "text",
		inputMode: "numeric",
		spellcheck: false,
		title: "Opacity",
		value: shownAlpha,
		disabled: () => none() || !!gradient(),
		onKeyDown: keys,
		onChange: (event) => {
			const next = parseFloat(event.currentTarget.value);
			if (!Number.isFinite(next) || none()) return (event.currentTarget.value = shownAlpha());
			edit(toHex({ ...colour(), a: clamp(next, 0, 100) / 100 }));
		},
	})();

	createEffect(() => {
		value();
		popover?.sync();
	});
	onCleanup(close);
	return h("div.colour-control", [swatch, hexInput, h("label.colour-control-alpha-box", [alphaInput, h("span.colour-picker-unit", "%")])])();
}

function openPicker({ anchor, value, edit, onClose }) {
	const doc = globalThis.document;
	const root = doc.createElement("div");
	root.className = "colour-picker";
	const picker = colourPicker({ value, edit });
	root.append(picker.element);
	root.addEventListener("pointerdown", (event) => event.stopPropagation());
	root.addEventListener("wheel", (event) => event.stopPropagation());
	doc.body.append(root);

	// In the Inspector it floats to the panel's left, level with the swatch, as Figma's does, so the
	// field stays in view; anywhere else, under the swatch. Kept inside the window either way.
	const { width, height } = root.getBoundingClientRect();
	const swatch = anchor.getBoundingClientRect();
	const panel = anchor.closest(".inspector")?.getBoundingClientRect();
	const x = panel ? panel.left - width - GAP : swatch.left;
	const y = panel ? swatch.top - GAP : swatch.bottom + GAP / 2;
	root.style.left = `${Math.max(GAP, Math.min(x, innerWidth - width - GAP))}px`;
	root.style.top = `${Math.max(GAP, Math.min(y, innerHeight - height - GAP))}px`;

	// A press anywhere else removes it. The swatch toggles it itself, so its presses are ignored here.
	const away = (event) => {
		if (!root.contains(event.target) && !event.target.closest?.(".swatch")) close();
	};
	const key = (event) => {
		if (event.key !== "Escape") return;
		event.stopPropagation(); // closes the picker only, not the Board selection
		close();
	};
	addEventListener("pointerdown", away, true);
	addEventListener("keydown", key, true);
	function close() {
		removeEventListener("pointerdown", away, true);
		removeEventListener("keydown", key, true);
		root.remove();
		onClose();
	}
	return { close, sync: picker.sync };
}
