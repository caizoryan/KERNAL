// Gradients as colour values (DOM-free). A colour field holds a CSS colour string; it can also hold a
// CSS gradient string, which the renderers paint across the mark's box:
//
//   linear-gradient([<angle> | to <side or corner>,] <stop>, <stop>, ...)
//   radial-gradient([<shape words>,] <stop>, <stop>, ...)
//
// An angle is in deg, turn, rad or grad (CSS: 0deg points up, 90deg right; the default is "to bottom").
// A stop is a colour with an optional position or two, as a percentage; unplaced stops are spread
// evenly between their neighbours, as in CSS. A radial gradient is a circle at the box's centre
// reaching its farthest corner (its shape words are read but ignored), so SVG and canvas agree.

const SIDES = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] };
const UNITS = { deg: 1, turn: 360, rad: 180 / Math.PI, grad: 0.9 };

export const isGradient = (value) => typeof value === "string" && /^\s*(linear|radial)-gradient\(/i.test(value);

// Splits at commas outside parentheses.
function split(text) {
	const parts = [];
	let depth = 0;
	let start = 0;
	for (let i = 0; i < text.length; i++) {
		if (text[i] === "(") depth++;
		else if (text[i] === ")") depth--;
		else if (text[i] === "," && depth === 0) {
			parts.push(text.slice(start, i).trim());
			start = i + 1;
		}
	}
	parts.push(text.slice(start).trim());
	return parts;
}

// The direction of a linear gradient, from its first argument: { angle } in degrees, or
// { corner: [sx, sy] } (resolved against the box at paint time), or null when it is a stop.
function direction(text) {
	const angle = text.match(/^(-?[\d.]+)(deg|turn|rad|grad)$/i);
	if (angle) return { angle: Number(angle[1]) * UNITS[angle[2].toLowerCase()] };
	const to = text.match(/^to\s+([a-z]+)(?:\s+([a-z]+))?$/i);
	if (!to) return null;
	const words = [to[1], to[2]].filter(Boolean).map((word) => word.toLowerCase());
	if (!words.every((word) => Object.hasOwn(SIDES, word))) return null;
	const [sx, sy] = words.reduce(([x, y], word) => [x + SIDES[word][0], y + SIDES[word][1]], [0, 0]);
	if (words.length === 2 && (sx === 0 || sy === 0)) return null;
	if (words.length === 1) return { angle: { top: 0, right: 90, bottom: 180, left: 270 }[words[0]] };
	return { corner: [sx, sy] };
}

// A stop's colour and its positions (0–1), e.g. "red", "red 20%", "rgb(0 0 0 / 50%) 10% 40%".
function stop(text) {
	const match = text.match(/^(.*?)((?:\s+-?[\d.]+%)*)$/);
	const colour = match[1].trim();
	if (!colour) return null;
	const positions = (match[2].match(/-?[\d.]+%/g) ?? []).map((p) => parseFloat(p) / 100);
	return positions.length ? positions.map((offset) => ({ colour, offset })) : [{ colour, offset: null }];
}

// { type: "linear", angle?, corner?, stops } or { type: "radial", stops }, each stop
// { colour, offset } with offsets 0–1 and never decreasing; null when `text` is not a gradient.
const gradients = new Map();
export function parseGradient(text) {
	if (!isGradient(text)) return null;
	if (gradients.has(text)) return gradients.get(text);
	const result = readGradient(text);
	if (gradients.size >= 32) gradients.delete(gradients.keys().next().value);
	gradients.set(text, result);
	return result;
}

function readGradient(text) {
	const match = text.trim().match(/^(linear|radial)-gradient\(([\s\S]*)\)$/i);
	if (!match) return null;
	const type = match[1].toLowerCase();
	const args = split(match[2]);
	const gradient = { type };
	if (type === "linear") {
		const dir = direction(args[0]);
		if (dir) args.shift();
		Object.assign(gradient, dir ?? { angle: 180 });
	} else if (/^(circle|ellipse|closest-|farthest-|at\s)|\sat\s/i.test(args[0])) args.shift();
	const stops = [];
	for (const arg of args) {
		const read = arg && stop(arg);
		if (!read) return null;
		stops.push(...read);
	}
	if (stops.length < 2) return null;
	gradient.stops = place(stops);
	return gradient;
}

// CSS's fix-up: the first stop defaults to 0, the last to 1, a stop never sits before an earlier one,
// and runs of unplaced stops are spread evenly between the placed ones around them.
function place(stops) {
	const out = stops.map((s) => ({ ...s }));
	if (out[0].offset == null) out[0].offset = 0;
	if (out.at(-1).offset == null) out.at(-1).offset = 1;
	let highest = -Infinity;
	for (const s of out) if (s.offset != null) s.offset = highest = Math.max(highest, s.offset);
	for (let i = 1; i < out.length; i++) {
		if (out[i].offset != null) continue;
		let j = i;
		while (out[j].offset == null) j++;
		const [from, to] = [out[i - 1].offset, out[j].offset];
		for (let k = i; k < j; k++) out[k].offset = from + ((to - from) * (k - i + 1)) / (j - i + 1);
		i = j;
	}
	return out.map(({ colour, offset }) => ({ colour, offset: Math.min(1, Math.max(0, offset)) }));
}

// Where a gradient sits over `box` ({ left, top, right, bottom }), in the box's coordinates:
// { x1, y1, x2, y2 } for a linear one (CSS's gradient line, through the centre, long enough that
// its ends touch the corners), { cx, cy, r } for a radial one.
export function gradientGeometry(gradient, box) {
	const [w, h] = [box.right - box.left, box.bottom - box.top];
	const [cx, cy] = [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
	if (gradient.type === "radial") return { cx, cy, r: Math.hypot(w, h) / 2 };
	let [dx, dy] = gradient.corner
		? [gradient.corner[0] * h, gradient.corner[1] * w]
		: [Math.sin((gradient.angle * Math.PI) / 180), -Math.cos((gradient.angle * Math.PI) / 180)];
	const length = Math.hypot(dx, dy) || 1;
	[dx, dy] = [dx / length, dy / length];
	const half = (Math.abs(w * dx) + Math.abs(h * dy)) / 2;
	return { x1: cx - dx * half, y1: cy - dy * half, x2: cx + dx * half, y2: cy + dy * half };
}
