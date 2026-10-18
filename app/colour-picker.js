// The Inspector's colour Control: a swatch showing the colour. Clicking it floats a picker beside
// the click, removed by a click anywhere else (or esc). The picker has two tabs: RGB (three sliders,
// a preview and a hex input) and HSL (a square with a draggable cursor, hue across and saturation
// up, and a slider for lightness). Like every Control it shows a value and emits edits: live while
// a gesture runs, one final edit when it ends. A colour is emitted as "#rrggbb"; "none" emits null.

import h from "solid-js/h";
import { onCleanup } from "solid-js";
import { hslToRgb, parseColour, rgbToHsl, toHex } from "/core/colour.js";

const GAP = 12;
const channels = [
	["r", "R"],
	["g", "G"],
	["b", "B"],
];

// Any CSS colour as { r, g, b }: our own parser first, then the browser (names, color-mix, ...).
function resolve(text) {
	const own = parseColour(text);
	if (own || typeof text !== "string" || !text.trim()) return own;
	const ctx = globalThis.document.createElement("canvas").getContext("2d");
	ctx.fillStyle = "#000001";
	ctx.fillStyle = text;
	const first = ctx.fillStyle;
	ctx.fillStyle = "#000002";
	ctx.fillStyle = text;
	return first === ctx.fillStyle ? parseColour(first) : null; // unchanged by an invalid value: not a colour
}

export function colourControl(_field, value, edit) {
	let picker = null;
	const close = () => picker?.close();
	const swatch = h("button.swatch", {
		type: "button",
		title: () => value() ?? "none",
		classList: () => ({ "swatch-none": value() == null || value() === "" }),
		style: () => ({ background: value() || "transparent" }),
		onClick: (event) => {
			if (picker) return close();
			picker = openPicker({ x: event.clientX, y: event.clientY, value, edit, onClose: () => (picker = null) });
		},
	})();
	onCleanup(close);
	return swatch;
}

function openPicker({ x, y, value, edit, onClose }) {
	const doc = globalThis.document;
	const root = doc.createElement("div");
	root.className = "colour-picker";
	let tab = "rgb";
	let rgb = resolve(value()) ?? { r: 0, g: 0, b: 0 };
	let hsl = rgbToHsl(rgb);
	let gesturing = false;

	const emit = (live) => edit(toHex(rgb), live);
	const setRgb = (next, live) => {
		rgb = next;
		const fresh = rgbToHsl(next);
		hsl = { h: fresh.s === 0 || fresh.l === 0 || fresh.l === 100 ? hsl.h : fresh.h, s: fresh.l === 0 || fresh.l === 100 ? hsl.s : fresh.s, l: fresh.l };
		emit(live);
		sync();
	};
	const setHsl = (next, live) => {
		hsl = next;
		rgb = hslToRgb(next);
		emit(live);
		sync();
	};

	// ---- pieces
	const tabs = doc.createElement("div");
	tabs.className = "colour-tabs";
	const tabButtons = Object.fromEntries(
		[["rgb", "RGB"], ["hsl", "HSL"]].map(([id, label]) => {
			const button = doc.createElement("button");
			button.type = "button";
			button.textContent = label;
			button.addEventListener("click", () => ((tab = id), sync()));
			tabs.append(button);
			return [id, button];
		})
	);
	const none = doc.createElement("button");
	none.type = "button";
	none.className = "colour-none";
	none.textContent = "none";
	none.addEventListener("click", () => edit(null));
	tabs.append(none);

	const body = doc.createElement("div");
	body.className = "colour-body";

	// RGB tab
	const rgbPane = doc.createElement("div");
	rgbPane.className = "colour-pane";
	const sliders = {};
	for (const [key, label] of channels) {
		const row = doc.createElement("label");
		row.className = "colour-row";
		const name = doc.createElement("span");
		name.textContent = label;
		const input = doc.createElement("input");
		input.type = "range";
		input.min = 0;
		input.max = 255;
		input.step = 1;
		const number = doc.createElement("output");
		input.addEventListener("input", () => setRgb({ ...rgb, [key]: Number(input.value) }, true));
		input.addEventListener("change", () => setRgb({ ...rgb, [key]: Number(input.value) }, false));
		row.append(name, input, number);
		rgbPane.append(row);
		sliders[key] = { input, number };
	}
	const preview = doc.createElement("div");
	preview.className = "colour-preview";
	const hex = doc.createElement("input");
	hex.type = "text";
	hex.className = "colour-hex";
	hex.spellcheck = false;
	hex.addEventListener("change", () => {
		const parsed = resolve(hex.value.trim());
		if (parsed) setRgb(parsed, false);
		else sync();
	});
	const previewRow = doc.createElement("div");
	previewRow.className = "colour-row colour-preview-row";
	previewRow.append(preview, hex);
	rgbPane.append(previewRow);

	// HSL tab
	const hslPane = doc.createElement("div");
	hslPane.className = "colour-pane";
	const square = doc.createElement("div");
	square.className = "colour-square";
	const cursor = doc.createElement("div");
	cursor.className = "colour-cursor";
	square.append(cursor);
	const lightness = doc.createElement("input");
	lightness.type = "range";
	lightness.className = "colour-lightness";
	lightness.min = 0;
	lightness.max = 100;
	lightness.step = 1;
	lightness.addEventListener("input", () => setHsl({ ...hsl, l: Number(lightness.value) }, true));
	lightness.addEventListener("change", () => setHsl({ ...hsl, l: Number(lightness.value) }, false));
	hslPane.append(square, lightness);

	const place = (event) => {
		const box = square.getBoundingClientRect();
		const across = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
		const down = Math.min(1, Math.max(0, (event.clientY - box.top) / box.height));
		return { ...hsl, h: across * 360, s: (1 - down) * 100 };
	};
	square.addEventListener("pointerdown", (event) => {
		event.preventDefault();
		square.setPointerCapture(event.pointerId);
		gesturing = true;
		setHsl(place(event), true);
	});
	square.addEventListener("pointermove", (event) => gesturing && square.hasPointerCapture(event.pointerId) && setHsl(place(event), true));
	const release = (event) => {
		if (!gesturing) return;
		gesturing = false;
		setHsl(place(event), false);
	};
	square.addEventListener("pointerup", release);
	square.addEventListener("pointercancel", release);

	// Everything shown is redrawn from rgb/hsl here.
	function sync() {
		for (const [id, button] of Object.entries(tabButtons)) button.classList.toggle("active", id === tab);
		// Re-attaching the pane being dragged would drop its pointer capture, so only swap on a tab change.
		const pane = tab === "rgb" ? rgbPane : hslPane;
		if (body.firstChild !== pane) body.replaceChildren(pane);
		for (const [key] of channels) {
			sliders[key].input.value = rgb[key];
			sliders[key].number.textContent = rgb[key];
			const [from, to] = [{ ...rgb, [key]: 0 }, { ...rgb, [key]: 255 }];
			sliders[key].input.style.background = `linear-gradient(to right, ${toHex(from)}, ${toHex(to)})`;
		}
		preview.style.background = toHex(rgb);
		if (doc.activeElement !== hex) hex.value = toHex(rgb);
		const light = Math.round(hsl.l);
		const rainbow = [0, 60, 120, 180, 240, 300, 360].map((hue) => `hsl(${hue} 100% ${light}%)`).join(", ");
		square.style.background = `linear-gradient(to bottom, hsl(0 0% ${light}% / 0), hsl(0 0% ${light}%)), linear-gradient(to right, ${rainbow})`;
		cursor.style.left = `${(hsl.h / 360) * 100}%`;
		cursor.style.top = `${(1 - hsl.s / 100) * 100}%`;
		cursor.style.background = toHex(rgb);
		lightness.value = hsl.l;
		lightness.style.background = `linear-gradient(to right, #000, hsl(${hsl.h} ${hsl.s}% 50%), #fff)`;
	}

	root.append(tabs, body);
	root.addEventListener("pointerdown", (event) => event.stopPropagation());
	root.addEventListener("wheel", (event) => event.stopPropagation());
	doc.body.append(root);
	sync();

	// Floats beside the click, kept inside the window.
	const { width, height } = root.getBoundingClientRect();
	root.style.left = `${Math.max(GAP, Math.min(x + GAP, innerWidth - width - GAP))}px`;
	root.style.top = `${Math.max(GAP, Math.min(y + GAP, innerHeight - height - GAP))}px`;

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
	return { close };
}
