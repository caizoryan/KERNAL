// Line breaking for text marks, shared by every renderer so text wraps the same everywhere.
// Words wrap to the box width, newlines are kept, and lines that would start below the box
// are dropped. Each line's y is the top of its em box.

export const font = ({ fontSize = 12, fontFamily = "sans-serif", fontWeight }) =>
	`${fontWeight ? `${fontWeight} ` : ""}${fontSize}px ${fontFamily}`;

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
	return lines.map((text, i) => ({ text, x, y: y + i * leading })).filter((line, i) => i === 0 || line.y + fontSize <= y + height);
}
