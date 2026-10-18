// The lens blur's Handle (ADR 0008): a closure a Frame mounts to edit the node where its result is
// drawn. It is just the iris, a circle (or polygon) at the lens's origin:
//   - drag inside the circle to move the origin (`originX`, `originY`);
//   - drag its edge to set the `radius`; its dot does too, and turns a polygon (`rotation`);
//   - drag the faint ring, or the other dot on it, to set the `focus` distance: the blur reaches its
//     full radius out there. The dot stays inside the area, so the ring can always be reached.
// Live while dragging, one edit on release. A wired field is left alone.

import { drag, mountDots } from "../../core/handles.js";
import { focusDot, focusDrag, irisDrag, irisPath, originDrag, originOf, radiusDrag } from "./iris.js";

const SVG = "http://www.w3.org/2000/svg";

export const lensBlurHandle = (inputs) => ({
	hit: ({ x, y }) => x >= 0 && y >= 0 && x <= inputs.width && y <= inputs.height,
	mount(ctx) {
		const { inputs: current, wired } = ctx;
		const base = { ...ctx, current };
		const root = document.createElement("div");
		root.className = "lens-handle";

		// The circle: a transparent body to grab, and the dashed outline.
		const dragging = new Set();
		ctx.cleanup(() => [...dragging].forEach((stop) => stop()));
		const iris = document.createElementNS(SVG, "svg");
		iris.setAttribute("class", "lens-iris");
		const body = document.createElementNS(SVG, "path");
		body.setAttribute("class", "lens-iris-body");
		body.addEventListener("pointerdown", (event) => drag(event, { ...base, dragging }, (origin, dx, dy) => originDrag(origin, dx, dy, wired())));
		// A wide, invisible stroke on the edge is what the pointer grabs to set the radius.
		const edge = document.createElementNS(SVG, "path");
		edge.setAttribute("class", "lens-iris-edge");
		edge.addEventListener("pointerdown", (event) => {
			const start = ctx.point(event.clientX, event.clientY);
			drag(event, { ...base, dragging }, (origin, dx, dy) => radiusDrag(origin, { x: start.x + dx, y: start.y + dy }, wired()));
		});
		iris.append(body, edge);

		// The focus ring, drawn under the iris.
		const ring = document.createElementNS(SVG, "svg");
		ring.setAttribute("class", "lens-focus");
		const ringPath = document.createElementNS(SVG, "path");
		// A wide, invisible stroke on top of the visible one is what the pointer grabs.
		const ringGrab = document.createElementNS(SVG, "path");
		ringGrab.setAttribute("class", "lens-focus-grab");
		ringGrab.addEventListener("pointerdown", (event) => {
			const start = ctx.point(event.clientX, event.clientY);
			drag(event, { ...base, dragging }, (origin, dx, dy) => {
				const at = originOf(origin);
				return wired().includes("focus") ? {} : { focus: Math.hypot(start.x + dx - at.x, start.y + dy - at.y) };
			});
		});
		ring.append(ringPath, ringGrab);
		root.append(ring, iris);

		ctx.track(() => {
			const values = current();
			const { x, y } = originOf(values);
			const r = Math.max(0, values.radius);
			Object.assign(iris.style, { left: `${x}px`, top: `${y}px`, width: `${2 * r}px`, height: `${2 * r}px`, margin: `${-r}px 0 0 ${-r}px` });
			iris.setAttribute("viewBox", `${-r} ${-r} ${2 * r || 1} ${2 * r || 1}`);
			body.setAttribute("d", irisPath(r, values.blades, values.curvature, values.rotation));
			edge.setAttribute("d", body.getAttribute("d"));
			const f = Math.max(0, values.focus);
			ring.style.display = f > 0 ? "" : "none";
			Object.assign(ring.style, { left: `${x}px`, top: `${y}px`, width: `${2 * f}px`, height: `${2 * f}px`, margin: `${-f}px 0 0 ${-f}px` });
			ring.setAttribute("viewBox", `${-f} ${-f} ${2 * f || 1} ${2 * f || 1}`);
			ringPath.setAttribute("d", irisPath(f, 0, 0, 0));
			ringGrab.setAttribute("d", ringPath.getAttribute("d"));
		});

		root.append(
			mountDots(base, {
				dots: () => {
					const values = current();
					const { x, y } = originOf(values);
					const angle = (values.rotation * Math.PI) / 180;
					return [
						{ key: "focus", ...focusDot(values), fields: (origin, dx, dy) => focusDrag(origin, dx, dy, wired()) },
						{ key: "iris", x: x + values.radius * Math.cos(angle), y: y + values.radius * Math.sin(angle), fields: (origin, dx, dy) => irisDrag(origin, dx, dy, wired()) },
					];
				},
			}),
		);
		return root;
	},
});
