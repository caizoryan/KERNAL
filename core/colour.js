// Colour maths for the Inspector's colour picker (DOM-free). A colour is { r, g, b } with each
// channel 0–255; HSL is { h: 0–360, s: 0–100, l: 0–100 }. Alpha is not kept.

const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));

// "#rgb", "#rrggbb" (alpha digits ignored), rgb(r, g, b) and hsl(h, s%, l%) (comma or space
// separated, alpha ignored). Anything else (a name, say) is null: the browser resolves those.
export function parseColour(text) {
	if (typeof text !== "string") return null;
	const value = text.trim().toLowerCase();
	let match = value.match(/^#([0-9a-f]{3,4})$/);
	if (match) {
		const [r, g, b] = [...match[1]].slice(0, 3).map((digit) => parseInt(digit + digit, 16));
		return { r, g, b };
	}
	match = value.match(/^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/);
	if (match) return { r: parseInt(match[1].slice(0, 2), 16), g: parseInt(match[1].slice(2, 4), 16), b: parseInt(match[1].slice(4, 6), 16) };
	match = value.match(/^(rgb|hsl)a?\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%?[\s,]+([\d.]+)%?\s*(?:[,/]\s*[\d.]+%?\s*)?\)$/);
	if (!match) return null;
	const [a, b, c] = [match[2], match[3], match[4]].map(Number);
	return match[1] === "rgb" ? { r: clamp(Math.round(a), 0, 255), g: clamp(Math.round(b), 0, 255), b: clamp(Math.round(c), 0, 255) } : hslToRgb({ h: a, s: b, l: c });
}

export function toHex({ r, g, b }) {
	return `#${[r, g, b].map((channel) => clamp(Math.round(channel), 0, 255).toString(16).padStart(2, "0")).join("")}`;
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
