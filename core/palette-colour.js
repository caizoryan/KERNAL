import { parseColour, toHex } from "./colour.js";
import names from "../vendor/color-name/color-name.js";

// Stable ordered or pseudorandom selection: changing time or render order does not reshuffle it.
export function paletteColour(palette, index, order) {
	if (!palette.length) return null;
	if (order === "random") {
		index = Math.imul(index ^ (index >>> 16), 0x45d9f3b);
		index = Math.imul(index ^ (index >>> 16), 0x45d9f3b);
		index = (index ^ (index >>> 16)) >>> 0;
	}
	return palette[((index % palette.length) + palette.length) % palette.length];
}

// Interpolate in RGB between consecutive palette entries, wrapping the last back to the first.
// Unrecognised colours stay at the current entry rather than generating an invalid colour.
export function interpolatePalette(palette, position) {
	if (!palette.length) return null;
	const index = Math.floor(position);
	const current = paletteColour(palette, index);
	const next = paletteColour(palette, index + 1);
	const amount = position - index;
	if (amount === 0 || palette.length === 1) return current;
	const a = rgb(current), b = rgb(next);
	if (!a || !b) return current;
	return toHex({ r: a.r + (b.r - a.r) * amount, g: a.g + (b.g - a.g) * amount, b: a.b + (b.b - a.b) * amount });
}

function rgb(value) {
	if (Array.isArray(value)) {
		const [c = 0, m = 0, y = 0, k = 0] = value.map((n) => Math.max(0, Math.min(100, n)) / 100);
		return { r: 255 * (1 - c) * (1 - k), g: 255 * (1 - m) * (1 - k), b: 255 * (1 - y) * (1 - k) };
	}
	const named = typeof value === "string" ? names[value.trim().toLowerCase()] : null;
	return named ? { r: named[0], g: named[1], b: named[2] } : parseColour(value);
}
