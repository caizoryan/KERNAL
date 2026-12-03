// Colour maths for the colour pickers (DOM-free). A colour is { r, g, b, a }: each channel 0–255 and
// alpha 0–1 (a missing `a` is opaque). HSL is { h: 0–360, s: 0–100, l: 0–100 }; HSV (the pickers'
// square: saturation across, value up) is { h: 0–360, s: 0–100, v: 0–100 }.

const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
const alphaOf = (text) => (text == null ? 1 : clamp(text.endsWith("%") ? parseFloat(text) / 100 : parseFloat(text), 0, 1));

// "#rgb", "#rgba", "#rrggbb", "#rrggbbaa", rgb()/rgba() and hsl()/hsla() (comma or space separated,
// alpha after a comma or a slash, as a number or a percentage). Anything else (a name, say) is null:
// the browser resolves those.
export function parseColour(text) {
	if (typeof text !== "string") return null;
	const value = text.trim().toLowerCase();
	let match = value.match(/^#([0-9a-f]{3,4})$/);
	if (match) {
		const [r, g, b, a = 255] = [...match[1]].map((digit) => parseInt(digit + digit, 16));
		return { r, g, b, a: a / 255 };
	}
	match = value.match(/^#([0-9a-f]{6})([0-9a-f]{2})?$/);
	if (match) {
		const pair = (i) => parseInt(match[1].slice(i, i + 2), 16);
		return { r: pair(0), g: pair(2), b: pair(4), a: match[2] ? parseInt(match[2], 16) / 255 : 1 };
	}
	match = value.match(/^(rgb|hsl)a?\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%?[\s,]+([\d.]+)%?\s*(?:[,/]\s*([\d.]+%?)\s*)?\)$/);
	if (!match) return null;
	const [a, b, c] = [match[2], match[3], match[4]].map(Number);
	const alpha = alphaOf(match[5]);
	return match[1] === "rgb"
		? { r: clamp(Math.round(a), 0, 255), g: clamp(Math.round(b), 0, 255), b: clamp(Math.round(c), 0, 255), a: alpha }
		: { ...hslToRgb({ h: a, s: b, l: c }), a: alpha };
}

// What a person types into a colour field: a hex with or without its "#" (3, 4, 6 or 8 digits),
// or anything parseColour reads. "" is null; so is anything unreadable.
export function parseTyped(text) {
	if (typeof text !== "string") return null;
	const value = text.trim();
	return parseColour(/^[0-9a-f]{3,4}$|^[0-9a-f]{6}$|^[0-9a-f]{8}$/i.test(value) ? `#${value}` : value);
}

// "#rrggbb", or "#rrggbbaa" when the colour is not opaque.
export function toHex({ r, g, b, a = 1 }) {
	const byte = (channel) => clamp(Math.round(channel), 0, 255).toString(16).padStart(2, "0");
	const alpha = clamp(a, 0, 1);
	return `#${byte(r)}${byte(g)}${byte(b)}${alpha < 1 ? byte(alpha * 255) : ""}`;
}

export function rgbToHsl({ r, g, b }) {
	const [red, green, blue] = [r, g, b].map((channel) => channel / 255);
	const max = Math.max(red, green, blue);
	const min = Math.min(red, green, blue);
	const l = (max + min) / 2;
	if (max === min) return { h: 0, s: 0, l: l * 100 };
	const d = max - min;
	const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
	const h = max === red ? (green - blue) / d + (green < blue ? 6 : 0) : max === green ? (blue - red) / d + 2 : (red - green) / d + 4;
	return { h: h * 60, s: s * 100, l: l * 100 };
}

export function hslToRgb({ h, s, l }) {
	const [sat, light] = [clamp(s, 0, 100) / 100, clamp(l, 0, 100) / 100];
	const hue = ((h % 360) + 360) % 360;
	const k = (n) => (n + hue / 30) % 12;
	const a = sat * Math.min(light, 1 - light);
	const f = (n) => light - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
	return { r: Math.round(f(0) * 255), g: Math.round(f(8) * 255), b: Math.round(f(4) * 255) };
}

export function rgbToHsv({ r, g, b }) {
	const max = Math.max(r, g, b) / 255;
	const min = Math.min(r, g, b) / 255;
	const { h } = rgbToHsl({ r, g, b });
	return { h, s: max === 0 ? 0 : ((max - min) / max) * 100, v: max * 100 };
}

export function hsvToRgb({ h, s, v }) {
	const [sat, value] = [clamp(s, 0, 100) / 100, clamp(v, 0, 100) / 100];
	const hue = ((h % 360) + 360) % 360;
	const f = (n) => {
		const k = (n + hue / 60) % 6;
		return value - value * sat * Math.max(0, Math.min(k, 4 - k, 1));
	};
	return { r: Math.round(f(5) * 255), g: Math.round(f(3) * 255), b: Math.round(f(1) * 255) };
}

// HSV and HSL name the same colours; these convert between them without going through RGB, so a
// hue survives a grey and a saturation survives black or white.
export function hsvToHsl({ h, s, v }) {
	const [sat, value] = [s / 100, v / 100];
	const l = value * (1 - sat / 2);
	const sl = l === 0 || l === 1 ? 0 : (value - l) / Math.min(l, 1 - l);
	return { h, s: sl * 100, l: l * 100 };
}

export function hslToHsv({ h, s, l }) {
	const [sat, light] = [s / 100, l / 100];
	const v = light + sat * Math.min(light, 1 - light);
	return { h, s: v === 0 ? 0 : 2 * (1 - light / v) * 100, v: v * 100 };
}

// Convert stored CMYK percentages for the browser's CSS paint APIs.
export function colourCSS(value) {
	if (!Array.isArray(value)) return value;
	const [c = 0, m = 0, y = 0, k = 0] = value.map((channel) => clamp(Number(channel) || 0, 0, 100) / 100);
	return `rgb(${[c, m, y].map((channel) => Math.round(255 * (1 - channel) * (1 - k))).join(", ")})`;
}
