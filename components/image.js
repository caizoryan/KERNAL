import { marksToCommands } from "../core/drawing.js";
// An image mark: the image at src, top-left at (x, y), width points wide; its height
// follows the image's aspect ratio.

export const id = "image";

export const schema = {
	src: { kind: "string", default: "" },
	x: { kind: "number", default: 50 },
	y: { kind: "number", default: 50 },
	width: { kind: "number", default: 100, min: 0 },
};

export const inputs = {
	src: { kind: "string" },
	x: { kind: "number" },
	y: { kind: "number" },
	width: { kind: "number" },
};

export const outputs = {
	marks: { kind: "marks" },
};

const graphicTransform = (inputs, data) => ({
	marks: [
		{ type: "image", x: inputs.x, y: inputs.y, width: inputs.width, src: inputs.src, ...("image" in data ? { image: data.image } : {}) },
	],
});

export const transform = (inputs, data) => {
	const output = graphicTransform(inputs, data);
	const commands = marksToCommands(output.marks);
	return { ...output, draw: commands[0] };
};
