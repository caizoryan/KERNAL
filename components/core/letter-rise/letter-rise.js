// Core letter-rise renders typography or supplies text to the graph.
import { letterMark, measurer, splitLetters, staggered } from "@lp/sdk/text-letters.js";
import { EASINGS } from "@lp/sdk/keyframes.js";

// Reveals text letter by letter, each sliding into place out of a mask. The text marks wired in
// are split into one text mark per letter (spaces skipped), standing where the text draws them.
// At `progress` 0 every letter waits `distance` ems below its place (`from` "above": above it); as
// `progress` rises they slide up into place one after another, and at 1 the text is whole.
//
// `mask` "line" shows each line of text only inside its own band (from the top of its em box to
// its descenders), so a letter rises out of nothing, as if from behind a slot; "none" lets the
// letters slide in unclipped. Once `progress` reaches 1 the letters come out unmasked (until they
// start to leave), so whatever moves them next (a letter-ring) is not cut off.
//
// `leave` (0–1) takes the text away the same way: the letters slide on, `distance` ems out past the
// other side of the mask (`to` "above", or "below"), one after another in the same order, gone at
// 1. Entering and leaving add up, so one node can bring a text in and later take it out.
//
// `stagger` (0–1) is how much of the move is spent setting off one after another (0: all at once;
// near 1, one at a time), `order` "reverse" starts from the last letter, and `easing` shapes each
// letter's own slide (keyframes' easings). Letters are found as letter-ring finds them
// (core/text-letters.js), so a letter-ring's output can be wired in: each of its letters is a line
// of its own, masked by its own band.

export const icon = "./letter-rise.svg";

export const schema = {
	progress: { kind: "number", default: 1, min: 0, max: 1, step: 0.01 },
	stagger: { kind: "number", default: 0.6, min: 0, max: 0.99, step: 0.01 },
	easing: { kind: "choice", options: Object.keys(EASINGS), default: "outCubic" },
	order: { kind: "choice", options: ["forward", "reverse"], default: "forward" },
	from: { kind: "choice", options: ["below", "above"], default: "below" },
	leave: { kind: "number", default: 0, min: 0, max: 1, step: 0.01 },
	to: { kind: "choice", options: ["above", "below"], default: "above" },
	distance: { kind: "number", default: 1.1, min: 0, step: 0.05 },
	mask: { kind: "choice", options: ["line", "none"], default: "line" },
};

export const inputs = {
	marks: { kind: "marks", collect: true },
	progress: { kind: "number" },
	leave: { kind: "number" },
	stagger: { kind: "number" },
	distance: { kind: "number" },
};

export const outputs = {
	marks: { kind: "marks" },
	count: { kind: "number" },
};

// How far below its baseline a line's band reaches, in ems: room for descenders.
const DESCENT = 0.28;

function draw(inputs, data = {}, context = {}) {
	const p = { ...data, ...inputs };
	const texts = [inputs.marks].flat(Infinity).filter((mark) => mark?.type === "text");
	const letters = splitLetters(texts, measurer(texts, context.invalidate));
	const n = letters.length;
	const ease = EASINGS[p.easing] ?? EASINGS.outCubic;
	const sign = p.from === "above" ? -1 : 1;
	const away = p.to === "below" ? 1 : -1;
	const leave = Number(p.leave) || 0;
	const timing = { stagger: p.stagger, ease, reverse: p.order === "reverse" };
	const marks = letters.map((letter, i) => {
		const t = staggered(p.progress, i, n, timing);
		const gone = leave > 0 ? staggered(leave, i, n, timing) : 0;
		return letterMark(letter, { middle: letter.middle + (sign * (1 - t) + away * gone) * p.distance * letter.fontSize });
	});
	// Gone: nothing to draw.
	if (leave >= 1) return { marks: [], count: n };
	if (p.mask === "none" || ((Number(p.progress) || 0) >= 1 && leave <= 0)) return { marks, count: n };
	// One clipped group per line: the line's band, as wide as its letters and an em either side.
	const lines = new Map();
	letters.forEach((letter, i) => {
		const line = lines.get(letter.line) ?? { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity, marks: [] };
		line.left = Math.min(line.left, letter.x - letter.fontSize);
		line.right = Math.max(line.right, letter.x + letter.fontSize);
		line.top = Math.min(line.top, letter.top);
		line.bottom = Math.max(line.bottom, letter.baseline + DESCENT * letter.fontSize);
		line.marks.push(marks[i]);
		lines.set(letter.line, line);
	});
	const groups = [...lines.values()].map(({ left, right, top, bottom, marks: lineMarks }) => ({
		type: "group",
		x: 0,
		y: 0,
		clip: [{ type: "rect", x: left, y: top, width: right - left, height: bottom - top }],
		marks: lineMarks,
	}));
	return { marks: groups, count: n };
}

export const transform = (inputs, data, context) => draw({ ...data, ...inputs }, data, context);
