// number's Display: the value it outputs, to two decimal places. Drag it sideways to change it like
// a slider (1 per pixel, 0.01 with Shift held); the drag shows live and is one edit on release. A
// wired value can't be dragged.
import h from "solid-js/h";

const format = (value) => (typeof value === "number" && Number.isFinite(value) ? String(Number(value.toFixed(2))) : String(value ?? ""));

export function NumberDisplay({ data, result, edit }) {
	const wired = () => Boolean(result()?.wired?.includes("value"));
	const onPointerDown = (event) => {
		if (event.button !== 0 || wired()) return;
		event.stopPropagation();
		event.preventDefault();
		const target = event.currentTarget;
		target.setPointerCapture(event.pointerId);
		const start = Number(data().value) || 0;
		const startX = event.clientX;
		let value = start;
		let moved = false;
		// (The event isn't named `moved`: that shadowed the flag, so release never committed.)
		const move = (event) => {
			const step = event.shiftKey ? 0.01 : 1;
			value = Number((start + Math.round(event.clientX - startX) * step).toFixed(2));
			moved = true;
			edit("value", value, true);
		};
		const up = () => {
			target.removeEventListener("pointermove", move);
			target.removeEventListener("pointerup", up);
			target.removeEventListener("pointercancel", up);
			if (moved) edit("value", value);
		};
		target.addEventListener("pointermove", move);
		target.addEventListener("pointerup", up);
		target.addEventListener("pointercancel", up);
	};
	return h("div.number-preview", { classList: () => ({ draggable: !wired() }), onPointerDown }, () => format(result()?.outputs?.value ?? data().value))();
}
