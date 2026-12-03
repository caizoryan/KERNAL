// The swirl's Handle (ADR 0008): the origin, drawn as the original's ring and cross where the wave
// starts (projected onto the middle plane in 3D). Drag it to move the origin; in 3D, drag anywhere
// else in the area to orbit the camera (left and right turn the yaw, up and down the pitch).
// Live while dragging, one edit on release. A wired field is left alone.


import { orbit, originAt, originPoint } from "./swirl-field.js";

const SVG = "http://www.w3.org/2000/svg";

export const swirlHandle = (values) => ({
	hit: ({ x, y }) => x >= 0 && y >= 0 && x <= values.width && y <= values.height,
	mount(ctx) {
		const { inputs: current, wired } = ctx;
		// What is drawn: the resolved inputs, over node data for the fields that are not inputs (`mode`).
		const drawn = () => ({ ...values, ...ctx.data(), ...current() });
		const free = (fields) => Object.fromEntries(Object.entries(fields ?? {}).filter(([key]) => !wired().includes(key)));

		const root = document.createElement("div");
		root.className = "swirl-handle";
		root.style.cssText = "position:absolute;inset:0;pointer-events:none";

		// In 3D, the area under the origin orbits the camera. Client pixels, so it turns as fast at any zoom.
		const area = document.createElement("div");
		area.className = "swirl-orbit";
		area.style.cssText = "position:absolute;left:0;top:0;pointer-events:auto;cursor:grab";
		area.addEventListener("pointerdown", (event) => ctx.drag(event, (origin, dx, dy) => free(orbit(origin, dx * ctx.scale(), dy * ctx.scale()))));

		const origin = document.createElementNS(SVG, "svg");
		origin.setAttribute("class", "swirl-origin");
		origin.setAttribute("viewBox", "-24 -24 48 48");
		origin.style.cssText = "position:absolute;pointer-events:auto;cursor:move;fill:none;stroke:#4285f4;stroke-width:2;overflow:visible";
		origin.innerHTML = '<circle class="swirl-origin-halo" r="23"/><circle class="swirl-origin-ring" r="13"/><circle class="swirl-origin-dot" r="4"/><path class="swirl-origin-cross" d="M-19 0h4M15 0h4M0-19v4M0 15v4"/>';
		origin.addEventListener("pointerdown", (event) => {
			const start = ctx.point(event.clientX, event.clientY);
			ctx.drag(event, (values, dx, dy) => free(originAt(values, start.x + dx, start.y + dy)));
		});
		root.append(area, origin);

		ctx.track(() => {
			const values = drawn();
			area.style.display = values.mode === "swirl3d" ? "" : "none";
			Object.assign(area.style, { width: `${values.width}px`, height: `${values.height}px` });
			const { x, y } = originPoint(values);
			// The ring stays the same size on screen however far the Frame is zoomed.
			const size = 48 / ctx.scale();
			Object.assign(origin.style, { left: `${x}px`, top: `${y}px`, width: `${size}px`, height: `${size}px`, margin: `${-size / 2}px 0 0 ${-size / 2}px` });
		});
		return root;
	},
});
