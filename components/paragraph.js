import { marksToCommands } from "../core/drawing.js";
import { paragraphWordWidth } from "../core/paragraph-metrics.js";
export const id = "paragraph";
export const schema = {
	text: { kind: "string", default: "Hello world" },
	x: { kind: "number", default: 0 },
	y: { kind: "number", default: 0 },
	width: { kind: "number", default: 80 },
	height: { kind: "number", default: 300 },
	fontFamily: { kind: "string", default: "Times New Roman" },
	fontSize: { kind: "number", default: 9 },
};
export const inputs = Object.fromEntries(Object.entries(schema).map(([key, field]) => [key, { kind: field.kind }]));
export const outputs = { marks: { kind: "marks" } };
function graphicTransform(props) {
	const words = props.text.split(" ");
	const marks = [];
	for (let y = props.y; words.length && y < props.y + props.height; y += props.leading || 12) {
		let x = props.x;
		while (words.length && x < props.x + props.width) {
			const word = words.shift();
			if (!word) break;
			marks.push({
				type: "text",
				x,
				y,
				text: word,
				fill: "black",
				fontFamily: word.length > 4 ? "sans-serif" : props.fontFamily,
				...(props.fontSize ? { fontSize: props.fontSize } : {}),
			});
			x += paragraphWordWidth(word) + paragraphWordWidth(" ");
		}
		if (props.width <= 0) break;
	}
	return { marks };
}

export const transform = (inputs, data) => {
	const output = graphicTransform(inputs, data);
	const commands = marksToCommands(output.marks);
	return { ...output, draw: ["Group", { draw: commands }] };
};
