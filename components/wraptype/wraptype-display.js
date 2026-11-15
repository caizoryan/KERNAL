// wraptype's Display: the node's output picture, fitted into the node with the frame outlined.
// Dragging it turns the cylinder (left and right edit `turn`, up and down `pitch`), live and one
// edit on release; a wired field holds still. "Reset view" restores the default angles.

import h from "solid-js/h";
import { createEffect, onCleanup, untrack } from "solid-js";
const DEGREES_PER_PIXEL = 0.4;
// The view's defaults and limits, as in wraptype.js's schema.
const VIEW = { pitch: { default: -32, min: -80, max: 80 }, turn: { default: -12, min: -90, max: 90 }, roll: { default: -10, min: -45, max: 45 } };
const clamp = (field, value) => Math.round(Math.max(VIEW[field].min, Math.min(VIEW[field].max, value)) * 10) / 10;

export function WraptypeDisplay({ data, result, editFields }) {
	const inputs = () => ({ ...data(), ...(result()?.inputs ?? {}) });
	const wired = () => result()?.wired ?? [];
	const free = (fields) => Object.fromEntries(Object.entries(fields).filter(([field]) => !untrack(wired).includes(field)));

	// Reuses the accordion's stage styles: a canvas filling the node, the frame over it, a bar below.
	const stage = h("div.accordion-stage")();
	const canvas = document.createElement("canvas");
	const frameBox = h("div.accordion-frame")();
	stage.append(canvas, frameBox);
	// The Board pans on a background drag: dragging here turns the type instead.
	for (const type of ["pointerdown", "dblclick"]) stage.addEventListener(type, (event) => event.stopPropagation());
	const g = canvas.getContext("2d");

	let frame = 0;
	const draw = () => {
		if (frame) return;
		frame = requestAnimationFrame(() => {
			frame = 0;
			const width = stage.clientWidth;
			const height = stage.clientHeight;
			if (!width || !height) return;
			const ratio = devicePixelRatio || 1;
			canvas.width = Math.round(width * ratio);
			canvas.height = Math.round(height * ratio);
			const { frameWidth = 1, frameHeight = 1 } = untrack(inputs);
			const scale = Math.min(width / frameWidth, height / frameHeight) * 0.92;
			const box = { width: frameWidth * scale, height: frameHeight * scale };
			box.left = (width - box.width) / 2;
			box.top = (height - box.height) / 2;
			Object.assign(frameBox.style, { width: `${box.width}px`, height: `${box.height}px`, left: `${box.left}px`, top: `${box.top}px` });
			const source = untrack(() => result()?.outputs?.marks?.[0]?.source);
			if (source?.width) g.drawImage(source, box.left * ratio, box.top * ratio, box.width * ratio, box.height * ratio);
		});
	};
	createEffect(() => {
		result()?.outputs?.marks;
		draw();
	});
	const observer = new ResizeObserver(draw);
	observer.observe(stage);

	// ---- dragging turns the cylinder
	let drag = null;
	canvas.addEventListener("pointerdown", (event) => {
		const { pitch, turn } = untrack(inputs);
		drag = { x: event.clientX, y: event.clientY, pitch, turn, fields: null };
		canvas.setPointerCapture(event.pointerId);
	});
	canvas.addEventListener("pointermove", (event) => {
		if (!drag) return;
		const fields = free({
			turn: clamp("turn", drag.turn + (event.clientX - drag.x) * DEGREES_PER_PIXEL),
			pitch: clamp("pitch", drag.pitch + (event.clientY - drag.y) * DEGREES_PER_PIXEL),
		});
		if (!Object.keys(fields).length) return;
		drag.fields = fields;
		editFields(fields, true);
	});
	const end = () => {
		if (drag?.fields) editFields(drag.fields, false);
		drag = null;
	};
	canvas.addEventListener("pointerup", end);
	canvas.addEventListener("pointercancel", end);

	const reset = () => {
		const fields = free(Object.fromEntries(Object.entries(VIEW).map(([field, { default: value }]) => [field, value])));
		if (Object.keys(fields).length) editFields(fields, false);
	};

	onCleanup(() => {
		cancelAnimationFrame(frame);
		observer.disconnect();
	});

	return h("div.accordion", stage, h("div.accordion-bar", [h("span", () => `${inputs().arc ?? 150}° arc · drag to turn`), h("button", { onClick: reset }, "Reset view")]));
}
