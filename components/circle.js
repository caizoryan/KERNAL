import { loadDisplay } from "../core/display.js";
import { marksToCommands } from "../core/drawing.js";
// A circle mark. Any field can be fed by an edge; otherwise node data is used.

export const id = "circle";

export const schema = {
	x: { kind: "number", default: 100 },
	y: { kind: "number", default: 100 },
	radius: { kind: "number", default: 50, min: 0 },
	strokeWeight: { kind: "number", default: 1, min: 0 },
	stroke: { kind: "colour", default: "black" },
	fill: { kind: "colour", default: null },
};

export const inputs = {
	fill: { kind: "colour" },
	stroke: { kind: "colour" },
	x: { kind: "number" },
	y: { kind: "number" },
	radius: { kind: "number" },
	strokeWeight: { kind: "number" },
};

export const outputs = {
	marks: { kind: "marks" },
	handle: { kind: "handle" },
};

const graphicTransform = (inputs, data) => ({
	marks: [
		{
			type: "circle",
			x: inputs.x,
			y: inputs.y,
			radius: Math.abs(inputs.radius),
			fill: inputs.fill,
			stroke: inputs.stroke,
			strokeWeight: inputs.strokeWeight,
		},
	],
});

export const transform = (inputs, data) => {
	const output = graphicTransform(inputs, data);
	const commands = marksToCommands(output.marks);
	return { ...output, draw: commands[0], handle: handle(inputs) };
};

// The Handle (ADR 0008): a closure a Frame mounts to edit this circle where it is drawn. It does
// nothing until mounted. `hit` tells the Frame whether a point (in the Frame's points) is on the
// circle; `mount` builds a bounding box that drags `x` and `y`, live while dragging and one
// edit on release. A wired field is left alone, so the box only moves along the free axes.
const handle = (inputs) => ({
	hit: ({ x, y }) => Math.hypot(x - inputs.x, y - inputs.y) <= Math.abs(inputs.radius),
	mount({ inputs: current, wired, edit, point, track }) {
		const box = document.createElement("div");
		box.className = "handle-box";
		box.style.cssText = "position:absolute;box-sizing:border-box;border:1px solid #08f;cursor:move;touch-action:none";
		track(() => {
			const { x, y, radius } = current();
			const r = Math.abs(radius);
			Object.assign(box.style, { left: `${x - r}px`, top: `${y - r}px`, width: `${2 * r}px`, height: `${2 * r}px` });
		});
		box.addEventListener("pointerdown", (event) => {
			if (event.button !== 0) return;
			event.preventDefault();
			event.stopPropagation();
			const free = ["x", "y"].filter((field) => !wired().includes(field));
			const origin = { x: current().x, y: current().y };
			const start = point(event.clientX, event.clientY);
			let fields = null;
			const move = (e) => {
				const at = point(e.clientX, e.clientY);
				fields = Object.fromEntries(free.map((field) => [field, origin[field] + at[field] - start[field]]));
				if (free.length) edit(fields, true);
			};
			const up = () => {
				removeEventListener("pointermove", move);
				removeEventListener("pointerup", up);
				if (fields && free.length) edit(fields);
			};
			addEventListener("pointermove", move);
			addEventListener("pointerup", up);
		});
		return box;
	},
});

export const display = await loadDisplay(() => import("../app/displays/preview.js"), "CirclePreviewDisplay");
