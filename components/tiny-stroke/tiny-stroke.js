import { loadDisplay } from "../../core/display.js";
import { mountBox, moveXY } from "../../core/handles.js";
// A port of ../tiny-stroke: freehand strokes drawn on a square `size` points across, its top-left
// at (x, y). Each stroke is `{ points: [[x, y], ...], stroke, strokeWeight }` in the square's own
// points and becomes one round-capped line mark, in list order (the first is painted first). New
// strokes take the node's `stroke` and `strokeWeight` and go in at `at`, the insertion point
// between strokes (0 is before the first). A wired `strokes` input replaces the node's own.

export const id = "tiny-stroke";
export const icon = "./tiny-stroke.svg";
export const display = await loadDisplay(() => import("./tiny-stroke-display.js"), "TinyStrokeDisplay");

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
	handle: { kind: "handle" },
};

export const transform = (inputs, data) => {
	const strokes = Array.isArray(inputs.strokes) ? inputs.strokes : [];
	const marks = strokes.map((stroke) => strokeMark(stroke, inputs.x ?? 0, inputs.y ?? 0));
	// `strokes` goes out by identity: outputs and Document data are immutable values (ADR 0013), and
	// nothing downstream mutates them (see test/tiny-stroke.test.js), so a clone buys nothing.
	return { marks, strokes, handle: handle(inputs, data) };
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

// The Handle (ADR 0008; movable, ADR 0012): a box over the square that moves `x`/`y`. Strokes keep their place in
// the square, so the grips do nothing. Wired fields are left alone.
const handle = (inputs, data) => ({
	hit: ({ x, y }) => {
		const left = inputs.x ?? 0;
		const top = inputs.y ?? 0;
		return x >= left && x <= left + data.size && y >= top && y <= top + data.size;
	},
	move: moveXY,
	mount(ctx) {
		const { inputs: current, data: own, wired } = ctx;
		return mountBox(
			{ ...ctx, current },
			{
				bounds: () => ({ left: current().x ?? 0, top: current().y ?? 0, width: own().size, height: own().size }),
				move: (origin, dx, dy) => moveXY(origin, dx, dy, wired()),
				resize: () => () => ({}),
			},
		);
	},
});
