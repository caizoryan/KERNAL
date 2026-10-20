// Clip: the marks it receives, shown only where the `mask` marks' shapes are (circles, rects,
// polygons, quads and paths; their fill and stroke don't matter, and lines, text and images add
// nothing). Wire the same shape into the mask and into a Frame to draw it and fill it in.

export const id = "clip";
export const icon = "./icons/clip.svg";

export const schema = {};

export const inputs = {
	marks: { kind: "marks", collect: true },
	mask: { kind: "marks", collect: true },
};

export const outputs = {
	marks: { kind: "marks" },
};

export const transform = (inputs) => ({
	marks: [{ type: "group", x: 0, y: 0, clip: (inputs.mask ?? []).flat(Infinity), marks: (inputs.marks ?? []).flat(Infinity) }],
});
