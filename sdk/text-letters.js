// Letter placements share the same font metrics and baselines as rendered text.
import { estimateWidth, font, layoutText, measureWith } from "./text-layout.js";
import { watchFonts } from "./media.js";

// Text marks as their letters, for components that move letters one by one (letter-ring,
// letter-rise): each letter where the renderers draw it, laid out with text-layout.js (wrapping,
// alignment, Runs) and measured as the canvas renderer measures, so a letter mark drawn from it
// lands on the same pixels as the text did.

// Every letter of the texts as { text, x (its middle), top (of its em box), middle, baseline, line
// (counting every line of every text), fontSize, font fields, fill }, where the renderers draw it.
// Spaces are skipped.
export function splitLetters(texts, measure) {
	const out = [];
	let line = -1;
	for (const mark of texts) {
		for (const { baseline, segments } of layoutText(mark, measure).lines) {
			line++;
			for (const segment of segments) {
				const characters = [...segment.text];
				let before = "";
				for (const character of characters) {
					const left = segment.x + measure(before, segment.font);
					before += character;
					if (!character.trim()) continue;
					const width = measure(character, segment.font);
					const ascent = ascentOf(measure, segment.font, segment.fontSize);
					out.push({
						text: character,
						x: left + width / 2,
						top: baseline - ascent,
						middle: baseline - 0.35 * segment.fontSize,
						baseline,
						line,
						fontSize: segment.fontSize,
						fontFamily: segment.fontFamily,
						fontWeight: segment.fontWeight,
						fontStyle: segment.fontStyle,
						fill: segment.fill,
					});
				}
			}
		}
	}
	return out;
}

const ascentOf = (measure, font, fontSize) => measure.ascent?.(font) ?? 0.8 * fontSize;

const sizeOf = (font) => parseFloat(font.match(/([\d.]+)px/)?.[1] ?? "12");
// Outside a browser, as the SVG renderer estimates: half an em per character, the ascent 0.8 em.
export let measurement;
export function measureFonts(fonts, invalidate) {
	watchFonts(fonts, invalidate);
	if (typeof OffscreenCanvas !== "function") return estimateWidth;
	return measurement ??= measureWith(new OffscreenCanvas(1, 1).getContext("2d"));
}

export const measurer = (texts, invalidate) => measureFonts(texts.map(font), invalidate);

// A letter as a text mark, its middle at (x, middle) and scaled by `scale`: centred on x, its em
// box's top placed so its baseline sits where the letter's own would.
export const letterMark = (letter, { x = letter.x, middle = letter.middle, scale = 1 } = {}) => {
	const fontSize = letter.fontSize * scale;
	return {
		type: "text",
		text: letter.text,
		x,
		y: middle - (letter.middle - letter.top) * scale,
		align: "center",
		fontSize,
		leading: fontSize,
		fontFamily: letter.fontFamily,
		fontWeight: letter.fontWeight,
		fontStyle: letter.fontStyle,
		fill: letter.fill,
	};
};

// How far along (0–1, eased) letter `i` of `n` is at overall `progress` (0–1), when `stagger`
// (0–0.99) of the time is spent setting them off one after another; `reverse` starts from the last.
export function staggered(progress, i, n, { stagger = 0, ease = (u) => u, reverse = false } = {}) {
	const spread = Math.min(0.99, Math.max(0, Number(stagger) || 0));
	const turn = reverse ? n - 1 - i : i;
	const delay = n > 1 ? (spread * turn) / (n - 1) : 0;
	return ease(Math.min(1, Math.max(0, ((Number(progress) || 0) - delay) / (1 - spread))));
}
