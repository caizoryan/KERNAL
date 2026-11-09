import { loadDisplay } from "../../core/display.js";
import { drag, markBounds, mountBox, moveXY } from "../../core/handles.js";
import { movePathPoint, pathHandles } from "../../core/path-edit.js";
// A path mark: an SVG path `d` (any of M L H V C S Q T A Z, absolute or relative), drawn moved by
// (x, y). It fills, strokes, or both: arcs, curves and stepped outlines that circles, rects and
// polygons cannot make.

export const id = "path";
export const icon = "../icons/path.svg";
export const display = await loadDisplay(() => import("./path-display.js"), "PathDisplay");

export const schema = {
	d: { kind: "string", default: "M0 100 A100 100 0 0 1 100 0 L100 100 Z" },
	x: { kind: "number", default: 50, group: "transform" },
	y: { kind: "number", default: 50, group: "transform" },
	strokeWeight: { kind: "number", default: 1, min: 0, group: "style" },
	stroke: { kind: "colour", default: "black", group: "style" },
	fill: { kind: "colour", default: null, group: "style" },
	lineCap: { kind: "choice", options: ["butt", "round", "square"], default: "butt", group: "style" },
	lineJoin: { kind: "choice", options: ["miter", "round", "bevel"], default: "miter", group: "style" },
};

export const inputs = {
	d: { kind: "string" },
	x: { kind: "number" },
	y: { kind: "number" },
	strokeWeight: { kind: "number" },
	fill: { kind: "colour" },
	stroke: { kind: "colour" },
};

export const outputs = {
	marks: { kind: "marks" },
	handle: { kind: "handle" },
};

export const transform = (inputs, data) => {
	const mark = {
		type: "path",
		d: String(inputs.d ?? ""),
		x: inputs.x,
		y: inputs.y,
		fill: inputs.fill,
		stroke: inputs.stroke,
		strokeWeight: inputs.strokeWeight,
		lineCap: data.lineCap,
		lineJoin: data.lineJoin,
	};
	return { marks: [mark], handle: handle(mark) };
};

// The Handle (ADR 0008; movable, ADR 0012): a box over the path's points (endpoints and control points) that moves
// `x`/`y`. A path has no single size to resize, so its grips do nothing. Double-clicking the box
// turns on point editing: a dot on each anchor (round) and curve control point (square) drags that
// point, rewriting `d` absolute; double-click again, or Escape, to go back. Wired fields are left alone.
// Movable (ADR 0012): the pure `move` always moves `x`/`y`; only the mounted box's body drag is
// disabled while point editing, since that state lives in `mount`.
const handle = (mark) => ({
	hit: ({ x, y }) => {
		const box = markBounds(mark);
		return !!box && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
	},
	move: moveXY,
	mount(ctx) {
		const { inputs: current, wired } = ctx;
		let editing = false;
		const root = document.createElement("div");
		root.className = "path-handle";
		const box = mountBox(
			{ ...ctx, current },
			{
				bounds: () => {
					const box = markBounds({ type: "path", ...current() });
					return box ? { left: box.left, top: box.top, width: box.right - box.left, height: box.bottom - box.top } : { left: 0, top: 0, width: 0, height: 0 };
				},
				move: (origin, dx, dy) => moveXY(origin, dx, dy, wired()),
				active: () => !editing,
				resize: () => () => ({}),
			},
		);
		const dots = document.createElement("div");
		dots.className = "handle-dots path-points";
		root.append(box, dots);

		const setEditing = (on) => {
			editing = on && !wired().includes("d");
			root.classList.toggle("editing", editing);
		};
		box.addEventListener("dblclick", (event) => (event.stopPropagation(), setEditing(!editing)));
		const onKey = (event) => editing && event.key === "Escape" && (event.stopPropagation(), setEditing(false));
		addEventListener("keydown", onKey, true);
		ctx.cleanup(() => removeEventListener("keydown", onKey, true));

		ctx.track(() => {
			const { d = "", x = 0, y = 0 } = current();
			const points = pathHandles(d);
			while (dots.children.length > points.length) dots.lastChild.remove();
			points.forEach((point, i) => {
				let dot = dots.children[i];
				if (!dot) {
					dot = document.createElement("div");
					dot.addEventListener("pointerdown", (event) =>
						drag(event, { ...ctx, current }, (origin, dx, dy) => ({ d: movePathPoint(origin.d, dot.point, dx, dy) })),
					);
					dots.append(dot);
				}
				dot.point = point;
				dot.className = `handle-dot path-${point.kind}`;
				Object.assign(dot.style, { left: `${x + point.x}px`, top: `${y + point.y}px` });
			});
		});
		return root;
	},
});
