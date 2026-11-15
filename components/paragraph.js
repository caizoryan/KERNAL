import { paragraphWordWidth } from "../core/paragraph-metrics.js";
export const id = "paragraph";
export const icon = "./icons/paragraph.svg";
export const schema = {
	text: { kind: "string", default: "Hello world", multiline: true, group: "typography" },
	x: { kind: "number", default: 0, group: "transform" },
	y: { kind: "number", default: 0, group: "transform" },
	width: { kind: "number", default: 80, group: "transform" },
	height: { kind: "number", default: 300, group: "transform" },
	fontFamily: { kind: "string", default: "Times New Roman", control: "font", group: "typography" },
	fontSize: { kind: "number", default: 9, group: "typography" },
	fontStyle: { kind: "choice", options: ["normal", "italic"], default: "normal", group: "typography" },
};
export const inputs = Object.fromEntries(Object.entries(schema).map(([key, field]) => [key, { kind: field.kind }]));
export const outputs = { marks: { kind: "marks" } };
export function transform(props) {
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
				...(props.fontStyle === "italic" && { fontStyle: "italic" }),
			});
			x += paragraphWordWidth(word) + paragraphWordWidth(" ");
		}
		if (props.width <= 0) break;
	}
	return { marks };
}
