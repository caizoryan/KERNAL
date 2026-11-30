import { font } from "../../app/renderers/text-layout.js";
import { markShapes } from "../../core/mark-rings.js";
import { unionRings } from "../../core/polygon-ops.js";

// Shape wrap: text set line by line against the shapes wired into `shape` (paths, polygons, quads,
// rects and circles, as union reads them; svg marks too), either `inside` them, lines filling
// their interior, or `around` them, lines flowing through the box at (x, y), width × height and
// stepping round the shapes as InDesign's text wrap does. `offset` keeps the text that many points
// clear of the outline (inside: in from it; around: out from it).
//
// The text is the string wired into `text`, else the text of the text marks wired into `marks`
// (a text node's output, its Runs kept, marks after the first starting new paragraphs), else the
// node's own `text`. Style fields left empty take the first text mark's, else the text defaults.
//
// Each line is `leading` points below the last. A line's band (its em box, `offset` taller above
// and below) is cut by the shapes into gaps; gaps narrower than `minWidth` are skipped, and the rest
// fill left to right with whole words, each gap one text mark (aligned in its gap by `align`).
// A word wider than every gap is set alone in the widest gap of the line rather than lost.
// With `break` set to `letters` the lines break between any two letters instead, filling each gap
// to its edge (spaces at a gap's ends are dropped). Text
// that does not fit is dropped. Widths are measured with the browser's canvas (estimated at half
// an em per character elsewhere), like the renderers, so lines break where they draw.

export const id = "shape-wrap";
export const icon = "./shape-wrap.svg";

export const schema = {
	mode: { kind: "choice", options: ["around", "inside"], default: "around" },
	offset: { kind: "number", default: 8, min: 0 },
	minWidth: { kind: "number", default: 16, min: 0 },
	break: { kind: "choice", options: ["words", "letters"], default: "words" },
	precision: { kind: "number", default: 1, min: 0.05 },
	text: { kind: "string", default: "", multiline: true, group: "typography" },
	fontSize: { kind: "number", default: null, min: 0, group: "typography" },
	leading: { kind: "number", default: null, min: 0, group: "typography" },
	fontFamily: { kind: "string", default: null, control: "font", group: "typography" },
	weight: { kind: "number", default: null, min: 100, max: 900, step: 100, group: "typography" },
	fontStyle: { kind: "choice", options: ["normal", "italic"], default: null, group: "typography" },
	align: { kind: "choice", options: ["left", "center", "right"], default: "left", group: "typography" },
	x: { kind: "number", default: 50, group: "transform" },
	y: { kind: "number", default: 50, group: "transform" },
	width: { kind: "number", default: 300, min: 0, group: "transform" },
	height: { kind: "number", default: 300, min: 0, group: "transform" },
	fill: { kind: "colour", default: null, group: "style" },
};

export const inputs = {
	shape: { kind: "marks", collect: true },
	// The text node's own Handle stays where its box was, not on the wrapped lines.
	marks: { kind: "marks", collect: true, handles: false },
	text: { kind: "string" },
	mode: { kind: "choice" },
	break: { kind: "choice" },
	offset: { kind: "number" },
	x: { kind: "number" },
	y: { kind: "number" },
	width: { kind: "number" },
	height: { kind: "number" },
	fontSize: { kind: "number" },
	leading: { kind: "number" },
	fontFamily: { kind: "string" },
	fill: { kind: "colour" },
};

export const outputs = { marks: { kind: "marks" } };

export function transform(inputs, data = {}, context = {}) {
	const p = { ...data, ...inputs };
	const story = storyOf(p, context.wired ?? []);
	if (!story.source.trim()) return { marks: [] };
	const measure = measurer(story, context.invalidate);
	return { marks: wrap(story, p, measure) };
}

// ---- the text: its source, its styled ranges and the base style

const STYLE_KEYS = ["fontSize", "fontFamily", "weight", "fontStyle", "fill", "leading"];

// The text marks among `marks`, groups opened (their transforms are not carried over).
const textMarks = (marks) =>
	(marks ?? []).flat(Infinity).flatMap((mark) => (mark?.type === "group" ? textMarks(mark.marks) : mark?.type === "text" ? [mark] : []));

// A text mark's own style in Run terms ({ weight } for its fontWeight).
const markStyle = (mark) => ({ fontSize: mark.fontSize, fontFamily: mark.fontFamily, weight: mark.fontWeight, fontStyle: mark.fontStyle, fill: mark.fill, leading: mark.leading });

// { source, base, ranges }: ranges are { start, end, style } over source, each style complete.
export function storyOf(p, wired = []) {
	const marks = textMarks(p.marks);
	const first = marks[0] ? markStyle(marks[0]) : {};
	const pick = (field, fallback) => p[field] ?? first[field] ?? fallback;
	const fontSize = Number(pick("fontSize", 12)) || 12;
	const base = {
		fontSize,
		fontFamily: pick("fontFamily", "sans-serif"),
		weight: pick("weight", undefined),
		fontStyle: pick("fontStyle", undefined),
		fill: pick("fill", "black"),
		leading: Number(p.leading ?? first.leading ?? fontSize) || fontSize,
	};
	// Pieces of [text, style differences]; each text mark is its own paragraph.
	let pieces;
	if (wired.includes("text") || !marks.length) pieces = [[String(p.text ?? ""), {}]];
	else {
		pieces = [];
		marks.forEach((mark, i) => {
			if (i) pieces.push(["\n", {}]);
			// The first mark's style is the base; later marks keep what differs from it.
			const own = i ? markStyle(mark) : {};
			const runs = Array.isArray(mark.runs) && mark.runs.length ? mark.runs : [{ text: String(mark.text ?? "") }];
			for (const run of runs) if (typeof run?.text === "string") pieces.push([run.text, { ...defined(own), ...defined(pickStyle(run)) }]);
		});
	}
	const ranges = [];
	let source = "";
	for (const [text, differs] of pieces) {
		if (!text) continue;
		ranges.push({ start: source.length, end: source.length + text.length, differs, style: complete({ ...base, ...differs }) });
		source += text;
	}
	const styled = ranges.some((range) => Object.keys(range.differs).length);
	return { source, base: complete(base), ranges, styled };
}

const pickStyle = (run) => Object.fromEntries(STYLE_KEYS.map((key) => [key, run[key]]));
const defined = (object) => Object.fromEntries(Object.entries(object).filter(([, value]) => value != null));
const complete = (style) => ({ ...style, font: font({ fontSize: style.fontSize, fontFamily: style.fontFamily, fontWeight: style.weight, fontStyle: style.fontStyle }) });

// ---- measuring

const size = (fontString) => parseFloat(fontString.match(/([\d.]+)px/)?.[1] ?? "12");
// Outside a browser, as the SVG renderer estimates: half an em per character.
export const estimate = (text, fontString) => text.length * size(fontString) * 0.5;

let context2d = null;
const requested = new Set();

// The browser's canvas measure when there is one. A font still loading is asked for once, and the
// node evaluates again when it arrives, so lines rebreak in the real font.
function measurer(story, invalidate) {
	if (typeof OffscreenCanvas === "undefined") return estimate;
	context2d ??= new OffscreenCanvas(1, 1).getContext("2d");
	if (typeof document !== "undefined" && document.fonts)
		for (const { style } of story.ranges) {
			if (requested.has(style.font) || document.fonts.check(style.font)) continue;
			requested.add(style.font);
			document.fonts.load(style.font).catch(() => {}).then(() => invalidate?.());
		}
	return (text, fontString) => {
		context2d.font = fontString;
		return context2d.measureText(text).width;
	};
}

// ---- the shapes as gaps along a band

// Every ring of the shapes, merged, as closed lists of [x, y].
export function shapeRings(marks, precision = 1) {
	const rings = markShapes(marks, precision).flatMap((shape) => shape.rings);
	if (!rings.length) return [];
	return unionRings(rings).flat();
}

// Where a horizontal line at `y` is inside the rings (even-odd), as sorted [left, right] pairs.
function crossings(rings, y) {
	const xs = [];
	for (const ring of rings)
		for (let i = 0; i < ring.length; i++) {
			const [ax, ay] = ring[i];
			const [bx, by] = ring[(i + 1) % ring.length];
			if (ay <= y !== by <= y) xs.push(ax + ((y - ay) * (bx - ax)) / (by - ay));
		}
	xs.sort((a, b) => a - b);
	const out = [];
	for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] > xs[i]) out.push([xs[i], xs[i + 1]]);
	return out;
}

// The heights to look along a band: its edges and every vertex inside it, where the outline turns.
// Between them each edge is straight, so the gaps are widest or narrowest at these.
function samples(rings, top, bottom) {
	const ys = new Set([top, bottom]);
	for (const ring of rings) for (const [, y] of ring) if (y > top && y < bottom) ys.add(y);
	return [...ys];
}

const intersectIntervals = (a, b) => {
	const out = [];
	for (const [l1, r1] of a) for (const [l2, r2] of b) if (Math.min(r1, r2) > Math.max(l1, l2)) out.push([Math.max(l1, l2), Math.min(r1, r2)]);
	return out.sort((p, q) => p[0] - q[0]);
};

const unionIntervals = (list) => {
	const out = [];
	for (const [l, r] of [...list].sort((a, b) => a[0] - b[0])) {
		const last = out.at(-1);
		if (last && l <= last[1]) last[1] = Math.max(last[1], r);
		else out.push([l, r]);
	}
	return out;
};

// The gaps text may take in the band from `top` to `bottom`.
//   inside: where the whole band is inside the shapes, `offset` in from the outline;
//   around: the box's width less wherever the shapes touch the band, `offset` out from them.
export function gaps(rings, top, bottom, { mode, offset = 0, left = -Infinity, right = Infinity }) {
	const ys = samples(rings, top - offset, bottom + offset);
	if (mode === "inside") {
		let inside = null;
		for (const y of ys) inside = inside ? intersectIntervals(inside, crossings(rings, y)) : crossings(rings, y);
		return (inside ?? []).map(([l, r]) => [l + offset, r - offset]).filter(([l, r]) => r > l);
	}
	const blocked = unionIntervals(ys.flatMap((y) => crossings(rings, y)).map(([l, r]) => [l - offset, r + offset]));
	const out = [];
	let at = left;
	for (const [l, r] of blocked) {
		if (l > at) out.push([at, Math.min(l, right)]);
		at = Math.max(at, r);
		if (at >= right) break;
	}
	if (at < right) out.push([at, right]);
	return out.filter(([l, r]) => r > l);
}

// ---- setting the lines

// The words (or, by letters, each letter) and paragraph breaks of the source: { start, end } with
// `break` for a newline. Spaces are never tokens, so a line never starts or ends on one.
function tokens(source, letters = false) {
	return [...source.matchAll(letters ? /\n|[^ \n]/gu : /\n|[^ \n]+/g)].map((m) => ({ start: m.index, end: m.index + m[0].length, break: m[0] === "\n" }));
}

export function wrap(story, p, measure = estimate) {
	const { source, base, ranges } = story;
	const widthOf = (a, b) => {
		let total = 0;
		for (const range of ranges) {
			const from = Math.max(a, range.start), to = Math.min(b, range.end);
			if (from < to) total += measure(source.slice(from, to), range.style.font);
		}
		return total;
	};
	const rings = shapeRings(p.shape, p.precision);
	const mode = p.mode === "inside" ? "inside" : "around";
	const offset = Math.max(0, Number(p.offset) || 0);
	const minWidth = Math.max(0, Number(p.minWidth) || 0);
	const shift = { center: 0.5, right: 1 }[p.align] ?? 0;
	const fontSize = base.fontSize;
	const leading = base.leading > 0 ? base.leading : fontSize;

	let top, bottom, left, right;
	if (mode === "inside") {
		if (!rings.length) return [];
		const points = rings.flat();
		top = Math.min(...points.map(([, y]) => y));
		bottom = Math.max(...points.map(([, y]) => y));
	} else {
		[left, top] = [Number(p.x) || 0, Number(p.y) || 0];
		right = left + Math.max(0, Number(p.width) || 0);
		bottom = top + Math.max(0, Number(p.height) || 0);
	}

	const words = tokens(source, p.break === "letters");
	const marks = [];
	let next = 0; // the next token to set
	for (let lineTop = top; lineTop + fontSize <= bottom + 1e-9 && next < words.length; lineTop += leading) {
		// A break at a line's start is an empty paragraph: it takes the line.
		if (words[next].break) {
			next++;
			continue;
		}
		const open = gaps(rings, lineTop, lineTop + fontSize, { mode, offset, left, right }).filter(([l, r]) => r - l >= minWidth);
		if (!open.length) continue;
		const widest = Math.max(...open.map(([l, r]) => r - l));
		for (let g = 0; g < open.length && next < words.length && !words[next].break; g++) {
			const [l, r] = open[g];
			const first = next;
			let end = first;
			while (end < words.length && !words[end].break && widthOf(words[first].start, words[end].end) <= r - l + 1e-6) end++;
			// A word wider than every gap goes alone into the widest one rather than holding up the text.
			if (end === first) {
				if (r - l < widest || widthOf(words[first].start, words[first].end) <= widest) continue;
				end = first + 1;
			}
			next = end;
			const start = words[first].start, stop = words[end - 1].end;
			const used = widthOf(start, stop);
			const x = l + Math.max(0, r - l - used) * shift;
			marks.push(lineMark(story, start, stop, { x, y: lineTop, width: Math.max(used, r - x), height: leading }));
		}
		// The paragraph ended on this line: its break is used up here, not by the next line.
		if (next > 0 && next < words.length && words[next].break && !words[next - 1].break && marks.at(-1)?.y === lineTop) next++;
	}
	return marks;
}

// One gap's text as a text mark: its slice of the source, with Runs when the story is styled.
function lineMark({ source, base, ranges, styled }, start, end, box) {
	const mark = {
		type: "text",
		...box,
		text: source.slice(start, end),
		fontSize: base.fontSize,
		leading: base.leading,
		fontFamily: base.fontFamily,
		fill: base.fill,
		...(base.weight != null && { fontWeight: base.weight }),
		...(base.fontStyle === "italic" && { fontStyle: "italic" }),
	};
	if (styled) {
		mark.runs = ranges
			.filter((range) => range.start < end && range.end > start)
			.map((range) => ({ text: source.slice(Math.max(start, range.start), Math.min(end, range.end)), ...range.differs }));
	}
	return mark;
}
