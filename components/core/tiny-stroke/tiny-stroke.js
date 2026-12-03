import { mountBox, moveXY } from "@lp/sdk/handles.js";
// A port of ../tiny-stroke: freehand strokes drawn on a square `size` points across, its top-left
// at (x, y). Each stroke is `{ points: [[x, y], ...], stroke, strokeWeight }` in the square's own
// points and becomes one round-capped line mark, in list order (the first is painted first). New
// strokes take the node's `stroke` and `strokeWeight` and go in at `at`, the insertion point
// between strokes (0 is before the first). A wired `strokes` input replaces the node's own.

export const id = "tiny-stroke";
export const icon = "./tiny-stroke.svg";


export const schema = {
	x: { kind: "number", default: 0, group: "transform" },
	y: { kind: "number", default: 0, group: "transform" },
	size: { kind: "number", default: 480, min: 1, group: "transform" },
	stroke: { kind: "colour", default: "#111111", group: "style" },
	strokeWeight: { kind: "number", default: 4, min: 1, max: 200, group: "style" },
	at: { kind: "number", default: 0, min: 0, step: 1 },
	strokes: { kind: "strokes", default: [] },
};

export const inputs = {
	x: { kind: "number" },
	y: { kind: "number" },
	strokes: { kind: "array" },
};

export const outputs = {
	marks: { kind: "marks" },
	strokes: { kind: "array" },
};

export const transform = (inputs, data) => {
	const { strokes: held, x, y } = { ...data, ...inputs };
	const strokes = Array.isArray(held) ? held : [];
	const marks = strokes.map((stroke) => strokeMark(stroke, x ?? 0, y ?? 0));
	// `strokes` goes out by identity: outputs and Document data are immutable values (ADR 0013), and
	// nothing downstream mutates them (see test/tiny-stroke.test.js), so a clone buys nothing.
	return { marks, strokes };
};

// One stroke as a line mark moved by (x, y). A single tap is a zero-length segment, which round
// caps draw as a dot.
export const strokeMark = ({ points = [], stroke, strokeWeight }, x, y) => {
	const drawn = points.length === 1 ? [points[0], points[0]] : points;
	return {
		type: "line",
		points: drawn.map(([px, py]) => ({ x: x + px, y: y + py })),
		stroke,
		strokeWeight,
		lineCap: "round",
		lineJoin: "round",
	};
};

// The Handle moves the drawing as a whole. The Board pad edits the strokes inside it.
export const handle = (wired, data) => {
	const { x = 0, y = 0, size } = { ...data, ...wired };
	return {
		hit: (point) => point.x >= x && point.x <= x + size && point.y >= y && point.y <= y + size,
		move: moveXY,
		mount: (base) => mountBox(base, {
			bounds: () => {
				const { x = 0, y = 0, size } = base.inputs();
				return { left: x, top: y, width: size, height: size };
			},
			move: (origin, dx, dy) => moveXY(origin, dx, dy, base.wired()),
		}),
	};
};

export { display } from "./display.js";
export const displayHeight = 235;
