import { loadDisplay } from "../core/display.js";
import { mountDots, movedFields } from "../core/handles.js";
// A line mark: a polyline through its points. Fed points draw through all of them;
// otherwise a single segment from (x1, y1) to (x2, y2).

export const id = "line";

export const schema = {
	x1: { kind: "number", default: 50 },
	y1: { kind: "number", default: 50 },
	x2: { kind: "number", default: 250 },
	y2: { kind: "number", default: 250 },
	strokeWeight: { kind: "number", default: 1, min: 0 },
	stroke: { kind: "colour", default: "black" },
	points: { kind: "points", default: null },
};

export const inputs = {
	points: { kind: "points" },
	strokeWeight: { kind: "number" },
	stroke: { kind: "colour" },
};

export const outputs = {
	draw: { kind: "drawing" },
	marks: { kind: "marks" },
	handle: { kind: "handle" },
};

export const transform = (inputs, data) => ({
	handle: handle(inputs, data),
	draw: [
		"Line",
		{
			...inputs,
			points: inputs.points ?? [
				{ x: data.x1, y: data.y1 },
				{ x: data.x2, y: data.y2 },
			],
		},
	],
	marks: [
		{
			type: "line",
			points: inputs.points ?? [
				{ x: data.x1, y: data.y1 },
				{ x: data.x2, y: data.y2 },
			],
			stroke: inputs.stroke,
			strokeWeight: inputs.strokeWeight,
		},
	],
});

// The Handle (ADR 0008): a dot on each endpoint of the single segment, each dragging its own
// `x`/`y` pair. A line fed `points` has no endpoints of its own to edit. Wired fields are left alone.
const handle = (inputs, data) => ({
	hit: ({ x, y }) => {
		if (inputs.points) return false;
		const { x1, y1, x2, y2 } = data;
		const length2 = (x2 - x1) ** 2 + (y2 - y1) ** 2;
		const t = length2 ? Math.max(0, Math.min(1, ((x - x1) * (x2 - x1) + (y - y1) * (y2 - y1)) / length2)) : 0;
		return Math.hypot(x - (x1 + t * (x2 - x1)), y - (y1 + t * (y2 - y1))) <= 6;
	},
	mount(ctx) {
		const { data: current, wired } = ctx;
		return mountDots(
			{ ...ctx, current },
			{
				dots: () => {
					if (wired().includes("points")) return [];
					const d = current();
					return [
						{ key: "1", x: d.x1, y: d.y1, fields: (origin, dx, dy) => movedFields(origin, dx, dy, wired(), ["x1", "y1"]) },
						{ key: "2", x: d.x2, y: d.y2, fields: (origin, dx, dy) => movedFields(origin, dx, dy, wired(), ["x2", "y2"]) },
					];
				},
			},
		);
	},
});

export const display = await loadDisplay(() => import("../app/displays/preview.js"), "LinePreviewDisplay");
