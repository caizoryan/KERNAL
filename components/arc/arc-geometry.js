// The arc's geometry, shared by the component and its Display.

const round = (n) => Math.round(n * 1000) / 1000;

// The arc's SVG path about (0, 0). One SVG arc command can't turn a full circle, so the sweep is
// drawn as two halves; a whole circle has no ends, so `close` only adds a Z.
export function arcPath(radius, start, end, close = "open") {
	const r = Math.abs(Number(radius) || 0);
	let from = Number(start) || 0;
	let to = Number(end) || 0;
	if (to < from) [from, to] = [to, from];
	const sweep = Math.min(to - from, 360);
	if (r === 0 || sweep === 0) return "";
	const at = (deg) => {
		const a = (deg * Math.PI) / 180;
		return `${round(r * Math.cos(a))} ${round(r * Math.sin(a))}`;
	};
	const mid = from + sweep / 2;
	const half = `A${round(r)} ${round(r)} 0 0 1`;
	const curve = `M${at(from)} ${half} ${at(mid)} ${half} ${at(from + sweep)}`;
	if (sweep >= 360) return close === "open" ? curve : `${curve} Z`;
	if (close === "chord") return `${curve} Z`;
	if (close === "pie") return `${curve} L0 0 Z`;
	return curve;
}
