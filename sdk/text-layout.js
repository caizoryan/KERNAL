// Line breaking for text marks, shared by every renderer (and later the editor) so text wraps and
// sits the same everywhere. Words wrap to the box width, newlines are kept, and lines that would
// start below the box are dropped. Every character of the text is kept: runs of spaces are drawn
// as typed, and a space where a line wraps isn't drawn but its offset belongs to the end of that
// line, so every source offset has a caret position. Lines are placed on baselines: the first one
// is the em-box ascent below `y` (where canvas always drew), later ones `leading` apart (the
// largest among a line's runs).
// `align` ("left", "center" or "right") places each line within the box: flush with its left edge
// (x), centred in its width, or flush with its right edge (x + width). A mark with no finite width
// (a letter, a label) has no box to align in, so the part of the line `align` names sits on x.

export const font = ({ fontSize = 12, fontFamily = "sans-serif", fontWeight, fontStyle }) =>
	`${fontStyle === "italic" ? "italic " : ""}${fontWeight ? `${fontWeight} ` : ""}${fontSize}px ${fontFamily}`;

// The width `text` takes in a segment's style: its measured width plus the segment's letter spacing after every character
// (as canvas and SVG letter-spacing draw it, so the last character's spacing counts too).
export const advance = (measure, text, style) => (text ? measure(text, style.font) + (style.letterSpacing || 0) * text.length : 0);

// measure(text, font) -> width in points. It may carry `measure.ascent(font) -> points`, the
// distance from the top of the em box to the baseline. Without one it is estimated at 0.8em.
const ascentOf = (measure, fontString) => measure.ascent?.(fontString) ?? 0.8 * parseFloat(fontString.match(/([\d.]+)px/)?.[1] ?? "12");

// Returns { lines, measure } (measure is kept so caretAt and offsetAt can measure prefixes). A line is
//   { baseline, x, width, text, start, end, segments }
// where `text` is what is drawn, `start`/`end` are offsets into mark.text (`end` also covers
// spaces hidden at a wrap), `width` is the width used for alignment (trailing spaces typed at the
// end of a paragraph are drawn and keep their caret positions, but don't count), and `segments`
// are the styled pieces drawn on the baseline:
//   { text, x, start, end, font, fontSize, fontFamily, fontWeight, fontStyle, fill, leading, letterSpacing }
// A text without `mark.runs` has one segment per line, in the mark's own style. With Runs (a list of
// { text, weight, fontStyle, fill, fontFamily, fontSize, leading, letterSpacing }, each holding only what differs
// from the mark) a line has one segment per run it touches, and `mark.text` is their concatenation.
// A line's baseline is the largest em-box ascent among its segments below the box top (first line)
// or the largest leading among its segments below the previous baseline.
export function layoutText(mark, measure) {
	const { x = 0, y = 0, width = Infinity, height = Infinity, fontSize = 12, leading = fontSize } = mark;
	const base = { fontSize, fontFamily: mark.fontFamily, fontWeight: mark.fontWeight, fontStyle: mark.fontStyle, fill: mark.fill, leading: leading ?? fontSize, letterSpacing: mark.letterSpacing ?? 0 };
	const styled = (run = {}) => {
		const style = {
			fontSize: run.fontSize ?? base.fontSize,
			fontFamily: run.fontFamily ?? base.fontFamily,
			fontWeight: run.weight ?? base.fontWeight,
			fontStyle: run.fontStyle ?? base.fontStyle,
			fill: run.fill ?? base.fill,
			leading: run.leading ?? base.leading,
			letterSpacing: run.letterSpacing ?? base.letterSpacing,
		};
		return { ...style, font: font(style) };
	};
	// Each run's style and the offsets it covers in the source.
	const ranges = [];
	let source = "";
	const runs = Array.isArray(mark.runs) ? mark.runs.filter((run) => run && typeof run.text === "string") : [];
	if (runs.length) {
		for (const run of runs) {
			ranges.push({ start: source.length, end: source.length + run.text.length, style: styled(run) });
			source += run.text;
		}
	} else source = String(mark.text ?? "");
	if (!ranges.length) ranges.push({ start: 0, end: source.length, style: styled() });
	const plain = styled();

	// The width of source[a, b): each run's part measured in its own font.
	const widthOf = (a, b) => {
		let total = 0;
		for (const range of ranges) {
			const from = Math.max(a, range.start);
			const to = Math.min(b, range.end);
			if (from < to) total += advance(measure, source.slice(from, to), range.style);
		}
		return total;
	};
	// The segments of source[a, b), left edge at `left`. An empty range keeps one empty segment in
	// the style of the character it sits at, so a caret has a place and the line has a height.
	const segmentsOf = (a, b, left) => {
		const segments = [];
		let at = left;
		for (const range of ranges) {
			const from = Math.max(a, range.start);
			const to = Math.min(b, range.end);
			if (from >= to) continue;
			const text = source.slice(from, to);
			segments.push({ text, x: at, start: from, end: to, ...range.style });
			at += advance(measure, text, range.style);
		}
		if (!segments.length) {
			const range = ranges.findLast((r) => r.start <= a && a < r.end) ?? ranges.findLast((r) => r.start <= a) ?? ranges[0];
			segments.push({ text: "", x: left, start: a, end: a, ...(range?.style ?? plain) });
		}
		return segments;
	};

	const pieces = []; // { start, end, textEnd } offsets into source
	let offset = 0;
	for (const paragraph of source.split("\n")) {
		let from = 0; // where the current line starts in the paragraph
		let drawnTo = 0; // end of the last word on the line
		let hasWord = false;
		for (const match of paragraph.matchAll(/ +|[^ ]+/g)) {
			const [token] = match;
			const at = match.index;
			if (token[0] === " ") continue;
			if (hasWord && widthOf(offset + from, offset + at + token.length) > width) {
				pieces.push({ start: offset + from, end: offset + at, textEnd: offset + drawnTo });
				from = at;
			}
			hasWord = true;
			drawnTo = at + token.length;
		}
		// A paragraph's last line keeps its trailing spaces: they were typed, so they are drawn.
		pieces.push({ start: offset + from, end: offset + paragraph.length, textEnd: offset + paragraph.length });
		offset += paragraph.length + 1;
	}
	const shift = { center: 0.5, right: 1 }[mark.align] ?? 0;
	const built = [];
	let previous = null;
	for (const piece of pieces) {
		const text = source.slice(piece.start, piece.textEnd);
		const aligned = widthOf(piece.start, piece.start + text.replace(/ +$/, "").length);
		const left = x + shift * ((Number.isFinite(width) ? width : 0) - aligned);
		const segments = segmentsOf(piece.start, piece.textEnd, left);
		const ascent = Math.max(...segments.map((s) => ascentOf(measure, s.font)));
		const baseline = previous ? previous.baseline + Math.max(...segments.map((s) => s.leading)) : y + ascent;
		previous = {
			baseline,
			x: left,
			width: aligned,
			text,
			start: piece.start,
			end: piece.end,
			segments,
			top: baseline - ascent,
			size: Math.max(...segments.map((s) => s.fontSize)),
		};
		built.push(previous);
	}
	// Lines that start below the box are dropped, but the first line always stays.
	const lines = built.filter((line, i) => i === 0 || line.top + line.size <= y + height).map(({ top, size, ...line }) => line);
	return { lines, measure };
}

// The line a caret at `offset` sits on: the last one that covers it, so an offset at a wrap
// belongs to the start of the next line. An offset past the last kept line clamps to it.
function lineFor(layout, offset) {
	const { lines } = layout;
	let found = lines[0];
	for (const line of lines) if (line.start <= offset && offset <= line.end) found = line;
	return found;
}

// Where the caret for a source offset goes: { x, baseline, line } (line is an index into lines).
// An offset inside spaces hidden at a wrap sits at the end of the drawn text.
export function caretAt(layout, offset) {
	const { lines, measure } = layout;
	const line = lineFor(layout, offset);
	const segment = line.segments.findLast((s) => s.start <= offset) ?? line.segments[0];
	const inside = Math.max(0, Math.min(offset, segment.end) - segment.start);
	return { x: segment.x + advance(measure, segment.text.slice(0, inside), segment), baseline: line.baseline, line: lines.indexOf(line) };
}

// The source offset nearest a point: the line whose baseline is nearest in y (halfway between
// baselines is the switch), then the character boundary nearest in x. Never inside hidden spaces.
export function offsetAt(layout, { x, y }) {
	const { lines, measure } = layout;
	let line = lines[0];
	for (let i = 1; i < lines.length; i++) if (y >= (lines[i - 1].baseline + lines[i].baseline) / 2) line = lines[i];
	const segment = line.segments.findLast((s) => s.x <= x) ?? line.segments[0];
	let best = segment.start;
	let bestGap = Infinity;
	for (let n = 0; n <= segment.text.length; n++) {
		const gap = Math.abs(x - (segment.x + advance(measure, segment.text.slice(0, n), segment)));
		if (gap < bestGap) [best, bestGap] = [segment.start + n, gap];
	}
	return best;
}

// The fallback used for SVG outside a browser.
export const estimateWidth = (text, font) => text.length * parseFloat(font.match(/([\d.]+)px/)?.[1] ?? "12") * 0.5;

// Letter spacing is the context's own where the browser has it; elsewhere each character is drawn at its place.
export function paintTextLines(ctx, lines, fill = (value) => value) {
	ctx.textBaseline = "alphabetic";
	const native = "letterSpacing" in ctx;
	for (const { baseline, segments } of lines) for (const segment of segments) {
		if (segment.fill == null || !segment.text) continue;
		ctx.font = segment.font;
		ctx.fillStyle = fill(segment.fill);
		const spacing = segment.letterSpacing || 0;
		if (!spacing) ctx.fillText(segment.text, segment.x, baseline);
		else if (native) {
			ctx.letterSpacing = `${spacing}px`;
			ctx.fillText(segment.text, segment.x, baseline);
			ctx.letterSpacing = "0px";
		} else {
			let x = segment.x;
			for (const char of segment.text) {
				ctx.fillText(char, x, baseline);
				x += ctx.measureText(char).width + spacing * char.length;
			}
		}
	}
}

export function measureWith(ctx) {
	const measure = (text, fontString) => {
		ctx.save();
		ctx.font = fontString;
		const { width } = ctx.measureText(text);
		ctx.restore();
		return width;
	};
	measure.ascent = (fontString) => {
		ctx.save();
		ctx.font = fontString;
		ctx.textBaseline = "top";
		const { alphabeticBaseline, fontBoundingBoxAscent } = ctx.measureText("M");
		ctx.restore();
		return Math.abs(alphabeticBaseline) || fontBoundingBoxAscent || undefined;
	};
	return measure;
}

