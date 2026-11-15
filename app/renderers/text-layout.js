// Line breaking for text marks, shared by every renderer so text wraps the same everywhere.
// Words wrap to the box width, newlines are kept, and lines that would start below the box
// are dropped. Each line's y is the top of its em box. `align` ("left", "center" or "right") says
// which part of each line sits on x.

export const font = ({ fontSize = 12, fontFamily = "sans-serif", fontWeight, fontStyle }) =>
	`${fontStyle === "italic" ? "italic " : ""}${fontWeight ? `${fontWeight} ` : ""}${fontSize}px ${fontFamily}`;

// measure(text, font) -> width in points.
export function layoutText(mark, measure) {
	const { x = 0, y = 0, width = Infinity, height = Infinity, fontSize = 12, leading = fontSize } = mark;
	const lines = [];
	for (const paragraph of String(mark.text ?? "").split("\n")) {
		let line = "";
		for (const word of paragraph.split(/ +/)) {
			const next = line ? `${line} ${word}` : word;
			if (line && measure(next, font(mark)) > width) {
				lines.push(line);
				line = word;
			} else line = next;
		}
		lines.push(line);
	}
	const shift = { center: 0.5, right: 1 }[mark.align] ?? 0;
	return lines
		.map((text, i) => ({ text, x: shift ? x - shift * measure(text, font(mark)) : x, y: y + i * leading })).filter((line, i) => i === 0 || line.y + fontSize <= y + height);
}
