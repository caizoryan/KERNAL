// The lens blur's Handle (ADR 0008): a closure a Frame mounts to edit the node where its result is
// drawn. It is only for positioning: the iris, a circle (or polygon) at the lens's origin, dragged
// to move the origin (`originX`, `originY`). The other fields are set from the node.
// Live while dragging, one edit on release. A wired field is left alone.

import { drag } from "../../core/handles.js";
import { irisPath, originDrag, originOf } from "./iris.js";

const SVG = "http://www.w3.org/2000/svg";

export const lensBlurHandle = (inputs) => ({
	hit: ({ x, y }) => x >= 0 && y >= 0 && x <= inputs.width && y <= inputs.height,
	mount(ctx) {
		const { inputs: current, wired } = ctx;
		const base = { ...ctx, current };
		const root = document.createElement("div");
		root.className = "lens-handle";

		// The circle: a transparent body to grab, with a dashed outline.
		const dragging = new Set();
		ctx.cleanup(() => [...dragging].forEach((stop) => stop()));
		const iris = document.createElementNS(SVG, "svg");
		iris.setAttribute("class", "lens-iris");
		const body = document.createElementNS(SVG, "path");
		body.setAttribute("class", "lens-iris-body");
		body.addEventListener("pointerdown", (event) => drag(event, { ...base, dragging }, (origin, dx, dy) => originDrag(origin, dx, dy, wired())));
		iris.append(body);
		root.append(iris);

		ctx.track(() => {
			const values = current();
			const { x, y } = originOf(values);
			const r = Math.max(0, values.radius);
			Object.assign(iris.style, { left: `${x}px`, top: `${y}px`, width: `${2 * r}px`, height: `${2 * r}px`, margin: `${-r}px 0 0 ${-r}px` });
			iris.setAttribute("viewBox", `${-r} ${-r} ${2 * r || 1} ${2 * r || 1}`);
			body.setAttribute("d", irisPath(r, values.blades, values.curvature, values.rotation));
		});
		return root;
	},
});
