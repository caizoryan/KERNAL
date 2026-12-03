// Core letter-ring renders typography or supplies text to the graph.
import { letterMark, measurer, splitLetters, staggered } from "@lp/sdk/text-letters.js";
import { EASINGS } from "@lp/sdk/keyframes.js";

// Splits the text marks wired in into one text mark per letter and moves the letters onto a
// circle. At `progress` 0 every letter stands where the text draws it (laid out as the renderers
// lay it out: wrapping, alignment, Runs), so the output looks just like the text; at 1 each
// stands upright with its middle on the circle round (`centreX`, `centreY`), `radius` out. The
// letters go round in reading order from `angle` degrees (0 straight up, clockwise), spread evenly
// over `sweep` degrees (360: the whole way, the last a step short of the first). Spaces are
// skipped, so only letters go round.
//
// `stagger` (0–1) is how much of the move is spent setting off one after another: 0 moves every
// letter at once, 0.5 sets the last off halfway through (each letter's own move takes the other
// half), and near 1 they go one at a time. `order` "reverse" sets the last letter off first.
// `easing` shapes each letter's own move (keyframes' easings). `size` scales the letters on the
// circle (1: as typed), growing or shrinking on the way.
//
// Letters are found by core/text-letters.js: measured with the browser's canvas, as the renderers
// measure (half an em per character outside a browser), a font still loading laid out again.

export const icon = "./letter-ring.svg";

export const schema = {
	progress: { kind: "number", default: 0, min: 0, max: 1, step: 0.01 },
	stagger: { kind: "number", default: 0.5, min: 0, max: 0.99, step: 0.01 },
	easing: { kind: "choice", options: Object.keys(EASINGS), default: "inOutCubic" },
	order: { kind: "choice", options: ["forward", "reverse"], default: "forward" },
	centreX: { kind: "number", default: 300, group: "transform" },
	centreY: { kind: "number", default: 300, group: "transform" },
	radius: { kind: "number", default: 200, min: 0, group: "transform" },
	angle: { kind: "number", default: 0, group: "transform" },
	sweep: { kind: "number", default: 360, group: "transform" },
	size: { kind: "number", default: 1, min: 0, step: 0.05, group: "transform" },
};

export const inputs = {
	marks: { kind: "marks", collect: true },
	...Object.fromEntries(Object.entries(schema).filter(([, field]) => field.kind === "number").map(([key]) => [key, { kind: "number" }])),
};

export const outputs = {
	marks: { kind: "marks" },
	count: { kind: "number" },
};

function draw(inputs, data = {}, context = {}) {
	const p = { ...data, ...inputs };
	const texts = [inputs.marks].flat(Infinity).filter((mark) => mark?.type === "text");
	const letters = splitLetters(texts, measurer(texts, context.invalidate));
	const n = letters.length;
	const ease = EASINGS[p.easing] ?? EASINGS.inOutCubic;
	const step = n > 1 ? (Math.abs(p.sweep) >= 360 ? p.sweep / n : p.sweep / (n - 1)) : 0;
	const marks = letters.map((letter, i) => {
		const t = staggered(p.progress, i, n, { stagger: p.stagger, ease, reverse: p.order === "reverse" });
		const radians = ((p.angle + step * i) * Math.PI) / 180;
		const target = { x: p.centreX + Math.sin(radians) * p.radius, y: p.centreY - Math.cos(radians) * p.radius };
		// The letter's middle (half its cap height above the baseline) travels in a straight line.
		return letterMark(letter, { x: letter.x + (target.x - letter.x) * t, middle: letter.middle + (target.y - letter.middle) * t, scale: 1 + (p.size - 1) * t });
	});
	return { marks, count: n };
}

export const transform = (inputs, data, context) => draw({ ...data, ...inputs }, data, context);
