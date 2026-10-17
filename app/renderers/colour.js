// Legacy colour arrays are CMYK percentages; renderer APIs require CSS colours.
export function colour(value) {
	if (!Array.isArray(value)) return value;
	const [c = 0, m = 0, y = 0, k = 0] = value.map((channel) => Math.max(0, Math.min(100, channel)) / 100);
	return `rgb(${[c, m, y].map((channel) => Math.round(255 * (1 - channel) * (1 - k))).join(", ")})`;
}
