// Core grid.
// A grid: lines `spacing` points apart across the box at (x, y), width × height points, as one
// path mark. The first lines sit `spacing` in from the left and top edges; the edges themselves
// are not drawn.

export const icon = "./grid.svg";

export const schema = {
	x: { kind: "number", default: 0, group: "transform" },
	y: { kind: "number", default: 0, group: "transform" },
	width: { kind: "number", default: 200, min: 0, group: "transform" },
	height: { kind: "number", default: 200, min: 0, group: "transform" },
	spacing: { kind: "number", default: 20, min: 1 },
	strokeWeight: { kind: "number", default: 1, min: 0, group: "style" },
	stroke: { kind: "colour", default: "black", group: "style" },
};

export const inputs = {
	x: { kind: "number" },
	y: { kind: "number" },
	width: { kind: "number" },
	height: { kind: "number" },
	spacing: { kind: "number" },
	strokeWeight: { kind: "number" },
	stroke: { kind: "colour" },
};

export const outputs = {
	marks: { kind: "marks" },
};

const steps = (length, spacing) => Array.from({ length: Math.max(0, Math.ceil(length / spacing) - 1) }, (_, i) => (i + 1) * spacing);

const render = ({ x, y, width, height, spacing, strokeWeight, stroke }) => {
	const gap = Math.max(1, spacing);
	const d = [...steps(width, gap).map((dx) => `M${x + dx} ${y}v${height}`), ...steps(height, gap).map((dy) => `M${x} ${y + dy}h${width}`)].join("");
	return { marks: [{ type: "path", d, x: 0, y: 0, fill: null, stroke, strokeWeight }] };
};

export const transform = (inputs, data, ctx) => render({ ...data, ...inputs }, data, ctx);
