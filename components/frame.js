// A Frame: displays the marks it receives on the Board, at width × height points, through
// the renderer chosen in its node data. Exports SVG, and PNG or JPEG at `dpi`.

export const id = "frame";

export const display = "frame";

export const schema = {
	width: { kind: "number", default: 300, min: 1 },
	height: { kind: "number", default: 300, min: 1 },
	renderer: { kind: "choice", options: ["canvas", "svg"], default: "canvas" },
	dpi: { kind: "number", default: 300, min: 1 },
};

export const inputs = {
	marks: { kind: "marks" },
};

export const outputs = {
	marks: { kind: "marks" },
};

export const transform = (inputs) => ({ marks: inputs.marks ?? [] });
