import { loadDisplay } from "../../core/display.js";
import { mountDots, movedFields } from "../../core/handles.js";
// A line mark: a polyline through its points. Fed points draw through all of them;
// otherwise a single segment from (x1, y1) to (x2, y2).

export const id = "line";
export const icon = "./line.svg";

export const schema = {
	x1: { kind: "number", default: 50, group: "transform" },
	y1: { kind: "number", default: 50, group: "transform" },
	x2: { kind: "number", default: 250, group: "transform" },
	y2: { kind: "number", default: 250, group: "transform" },
	strokeWeight: { kind: "number", default: 1, min: 0, group: "style" },
	stroke: { kind: "colour", default: "black", group: "style" },
	points: { kind: "points", default: null },
};

export const inputs = {
	points: { kind: "points" },
	strokeWeight: { kind: "number" },
	stroke: { kind: "colour" },
};

export const outputs = {
	marks: { kind: "marks" },
	handle: { kind: "handle" },
};

export const transform = (inputs, data) => ({
	handle: handle(inputs, data),
	marks: [
		{
			type: "line",
			points: drawn(inputs.points, data),
			stroke: inputs.stroke,
			strokeWeight: inputs.strokeWeight,
		},
	],
});

// The polyline drawn: the fed points, otherwise the single segment from the node's own endpoints.
const drawn = (points, data) => points ?? [{ x: data.x1, y: data.y1 }, { x: data.x2, y: data.y2 }];

const distanceToSegment = ({ x, y }, a, b) => {
	const length2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
	const t = length2 ? Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / length2)) : 0;
	return Math.hypot(x - (a.x + t * (b.x - a.x)), y - (a.y + t * (b.y - a.y)));
};

// The Handle (ADR 0008; movable, ADR 0012): hit by the segments drawn (from the resolved inputs). A dot on each
// endpoint of the single segment drags its own `x`/`y` pair; a line drawing through fed `points`
// has no endpoints of its own to edit, so it offers no dots but can still be selected.
// Wired fields are left alone.
// Movable (ADR 0012): both endpoints translate together; a line drawing through fed `points` has none to move.
const moveLine = (origin, dx, dy, wired) =>
	wired.includes("points") || origin.points ? {} : movedFields(origin, dx, dy, wired, ["x1", "y1", "x2", "y2"]);

const handle = (inputs, data) => ({
	hit: (at) => {
		const points = drawn(inputs.points, data);
		return points.slice(1).some((point, i) => distanceToSegment(at, points[i], point) <= 6);
	},
	move: moveLine,
	mount(ctx) {
		const { data: current, wired, inputs: resolved } = ctx;
		return mountDots(
			{ ...ctx, current },
			{
				dots: () => {
					if (wired().includes("points") || resolved().points) return [];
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

export const display = await loadDisplay(() => import("./line-display.js"), "LinePreviewDisplay");
