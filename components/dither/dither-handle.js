// The dither's Handle (ADR 0008): a closure a Frame mounts to edit the node where its result is drawn.
//   - drag the origin dot to move the clean spot (`originX`, `originY`);
//   - drag the focus dot, or the faint ring it sits on, to set the `focus` distance: the dither is fully applied
//     its full amount out there. The dot stays inside the area, so the ring can always be reached;
//   - drag the size dot, which sits to the right of the origin, to set the dither `size`: its distance
//     from the origin is 20 on-screen points plus the size, so it moves one-for-one with the dither.
// Live while dragging, one edit on release. A wired field is left alone.

import { drag, mountDots } from "../../core/handles.js";
import { focusDot, focusDrag, irisPath, originDrag, originOf } from "../lens-blur/iris.js";
import { sizeDot, sizeDrag } from "../grain/size.js";

const SVG = "http://www.w3.org/2000/svg";

export const ditherHandle = (inputs) => ({
	hit: ({ x, y }) => x >= 0 && y >= 0 && x <= inputs.width && y <= inputs.height,
	mount(ctx) {
		const { inputs: current, wired } = ctx;
		const base = { ...ctx, current };
		const root = document.createElement("div");
		root.className = "dither-handle";

		const dragging = new Set();
		ctx.cleanup(() => [...dragging].forEach((stop) => stop()));
		const ring = document.createElementNS(SVG, "svg");
		ring.setAttribute("class", "dither-focus");
		const ringPath = document.createElementNS(SVG, "path");
		// A wide, invisible stroke on top of the visible one is what the pointer grabs.
		const ringGrab = document.createElementNS(SVG, "path");
		ringGrab.setAttribute("class", "dither-focus-grab");
		ringGrab.addEventListener("pointerdown", (event) => {
			const start = ctx.point(event.clientX, event.clientY);
			drag(event, { ...base, dragging }, (origin, dx, dy) => {
				const at = originOf(origin);
				return wired().includes("focus") ? {} : { focus: Math.hypot(start.x + dx - at.x, start.y + dy - at.y) };
			});
		});
		ring.append(ringPath, ringGrab);
		root.append(ring);

		ctx.track(() => {
			const values = current();
			const { x, y } = originOf(values);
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
					return [
						{ key: "focus", ...focusDot(values), fields: (origin, dx, dy) => focusDrag(origin, dx, dy, wired()) },
						{ key: "size", ...sizeDot(values), fields: (origin, dx, dy) => sizeDrag(origin, dx, wired()) },
						{ key: "origin", ...originOf(values), fields: (origin, dx, dy) => originDrag(origin, dx, dy, wired()) },
					];
				},
			}),
		);
		return root;
	},
});
