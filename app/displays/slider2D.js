// slider2D's Display: an {x, y} point dragged on a square pad, each axis between the node's
// min and max (0 and 1000 by default), y growing downward like the canvas. Shows live while
// dragging; one drag is one edit.

import h from "solid-js/h";

export function Slider2DDisplay({ data, edit }) {
	const lo = () => data().min ?? 0;
	const hi = () => data().max ?? 1000;
	const pointValue = () => data().point ?? { x: data().x ?? 10, y: data().y ?? 10 };
	const place = (point) => `left:${((point.x - lo()) / (hi() - lo() || 1)) * 100}%;top:${((point.y - lo()) / (hi() - lo() || 1)) * 100}%`;
	let dragging = null;
	const read = (event, pad) => {
		const box = pad.getBoundingClientRect();
		const across = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
		const down = Math.min(1, Math.max(0, (event.clientY - box.top) / box.height));
		return { x: lo() + across * (hi() - lo()), y: lo() + down * (hi() - lo()) };
	};
	const dot = h("div.dot", { style: () => place(dragging ?? pointValue()) })();
	const pad = h(
		"div.pad",
		{
			onPointerDown: (event) => {
				pad.setPointerCapture(event.pointerId);
				dragging = read(event, pad);
				dot.style.cssText = place(dragging);
				edit("point", dragging, true);
			},
			onPointerMove: (event) => {
				if (!dragging) return;
				dragging = read(event, pad);
				dot.style.cssText = place(dragging);
				edit("point", dragging, true);
			},
			onPointerUp: () => {
				if (!dragging) return;
				const next = dragging;
				dragging = null;
				edit("point", next);
			},
		},
		dot
	)();
	return h("div.controls", [h("label", "point"), pad]);
}
