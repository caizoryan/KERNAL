// Dragging a panel's edge to set its width (the Outline's right edge, the Inspector's left edge).
// `side` is the edge dragged: "right" grows the panel as the pointer moves right, "left" as it moves left.
// `setWidth` receives whole pixels, never below `min`; the CSS max-width caps the other end.
export function onEdgeResizeDown(event, { panel, side, min, setWidth }) {
	if (event.button !== 0) return;
	event.preventDefault();
	const grip = event.currentTarget;
	const sign = side === "left" ? -1 : 1;
	// The CSS width (content-box or border-box, as the panel is styled), so the first move doesn't jump by the padding.
	const start = { x: event.clientX, width: parseFloat(getComputedStyle(panel()).width) };
	grip.setPointerCapture(event.pointerId);
	grip.classList.add("dragging");
	const move = (e) => setWidth(Math.round(Math.max(min, start.width + sign * (e.clientX - start.x))));
	const end = () => {
		grip.classList.remove("dragging");
		grip.removeEventListener("pointermove", move);
		grip.removeEventListener("pointerup", end);
		grip.removeEventListener("pointercancel", end);
	};
	grip.addEventListener("pointermove", move);
	grip.addEventListener("pointerup", end);
	grip.addEventListener("pointercancel", end);
}
