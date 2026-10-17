// Line breaking for text marks, shared by every renderer so text wraps the same everywhere.
// Words wrap to the box width, newlines are kept, and lines that would start below the box
// are dropped. Each line's y is the top of its em box.

export const font = ({ fontSize, fontFamily }) => `${fontSize}px ${fontFamily}`;

// measure(text, font) -> width in points.
export function layoutText(mark, measure) {
	const { x, y, width, height, leading } = mark;
	const lines = [];
	for (const paragraph of mark.text.split("\n")) {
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
	return lines
		.map((text, i) => ({ text, x, y: y + i * leading }))
		.filter((line, i) => i === 0 || line.y + mark.fontSize <= y + height);
}
