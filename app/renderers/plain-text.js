// Plain text layout for text marks: newlines kept, words wrapped to the mark's width, lines on baselines.
// Ticket 10's text-layout.js replaces this for styled runs; renderers take the layout function as an option.

export const fontOf = ({ fontSize = 12, fontFamily = "sans-serif", fontWeight, fontStyle }) => `${fontStyle === "italic" ? "italic " : ""}${fontWeight ? `${fontWeight} ` : ""}${fontSize}px ${fontFamily}`;

// measure(text, font) -> width in points. Returns lines [{ text, x, baseline }]; the first baseline is 0.8em below `y`,
// later ones `leading` apart; `align` places each line within `width`.
export function layoutPlainText(mark, measure) {
	const { x = 0, y = 0, width = Infinity, fontSize = 12, leading = fontSize, align = "left" } = mark;
	const font = fontOf(mark);
	const lines = [];
	for (const paragraph of String(mark.text ?? "").split("\n")) {
		let line = "";
		for (const word of paragraph.split(" ")) {
			const tried = line ? `${line} ${word}` : word;
			if (line && measure(tried, font) > width) (lines.push(line), (line = word));
			else line = tried;
		}
		lines.push(line);
	}
	return lines.map((text, i) => {
		const slack = Number.isFinite(width) ? width - measure(text, font) : 0;
		return { text, x: x + (align === "center" ? slack / 2 : align === "right" ? slack : 0), baseline: y + 0.8 * fontSize + i * leading };
	});
}

// Without a canvas (SVG export outside a browser, tests): half an em per character.
export const estimateWidth = (text, font) => text.length * parseFloat(font.match(/([\d.]+)px/)?.[1] ?? "12") * 0.5;
