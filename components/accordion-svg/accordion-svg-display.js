// accordion-svg's Display: the node's `svg` output, fitted into the node. Drag empty space to orbit
// (editing `yaw` and `pitch`), the wheel to zoom (editing `zoom`), and drag either end panel to
// fold the sheet in or out; each is live and one edit per gesture (a run of wheel notches is one),
// and a wired field is never edited.

import h from "solid-js/h";
import { createEffect, onCleanup, untrack } from "solid-js";
import { foldForSpan, foldPanels } from "../accordion/accordion-geometry.js";
import { camera, faces, onPanel, project } from "./projection.js";

const DEFAULTS = { yaw: 20, pitch: 15, zoom: 1 };
// Degrees the camera turns per screen pixel dragged.
const TURN = 0.4;

// Whether (x, y) is inside the polygon `points`.
function inside(points, x, y) {
	let hit = false;
	for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
		const [a, b] = [points[i], points[j]];
		if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
	}
	return hit;
}

export function AccordionSvgDisplay({ data, result, edit, editFields }) {
	const inputs = () => ({ ...DEFAULTS, ...data(), ...(result()?.inputs ?? {}) });
	const wired = () => result()?.wired ?? [];
	const free = (fields) => Object.fromEntries(Object.entries(fields).filter(([field]) => !untrack(wired).includes(field)));

	const stage = h("div.accordion-stage.accordion-svg-stage")();
	// The Board pans on a background drag and on the wheel: both belong to the scene here.
	for (const type of ["pointerdown", "wheel", "dblclick"]) stage.addEventListener(type, (event) => event.stopPropagation());
	createEffect(() => {
		stage.innerHTML = result()?.outputs?.svg ?? "";
		const svg = stage.firstElementChild;
		if (svg) svg.removeAttribute("width"), svg.removeAttribute("height");
	});

	// The pointer in the frame's points.
	const point = (event) => {
		const svg = stage.firstElementChild;
		const at = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM().inverse());
		return { x: at.x, y: at.y };
	};
	const panels = () => foldPanels(inputs());
	// The end panel under the pointer, if the nearest panel there is an end: its side (-1 or 1).
	const endAt = (at) => {
		if (untrack(wired).includes("fold")) return null;
		const p = untrack(inputs);
		const shown = untrack(panels) ?? [];
		const hit = faces(camera(p), shown, p.height).reverse().find((face) => inside(face.corners, at.x, at.y));
		if (!hit) return null;
		if (hit.panel.index === 0) return -1;
		if (hit.panel.index === shown.length - 1) return 1;
		return null;
	};

	let gesture = null;
	stage.addEventListener("pointerdown", (event) => {
		if (event.button !== 0 || !stage.firstElementChild) return;
		event.preventDefault();
		stage.setPointerCapture(event.pointerId);
		const at = point(event);
		const p = untrack(inputs);
		const side = endAt(at);
		if (side) {
			// Moving the end along the sheet's axis: how far the screen moves per point of x there.
			const shown = untrack(panels);
			const end = side < 0 ? shown[0] : shown.at(-1);
			const edge = onPanel(end, p.height, side < 0 ? end.start : end.start + end.width, p.height / 2);
			const cam = camera(p);
			const [a, b] = [project(cam, edge), project(cam, { ...edge, x: edge.x + side })];
			const axis = a && b ? { x: b.x - a.x, y: b.y - a.y } : { x: side, y: 0 };
			gesture = { kind: "fold", at, axis, half: (p.length * Math.cos((p.fold * Math.PI) / 2)) / 2, value: p.fold };
		} else if (!(untrack(wired).includes("yaw") && untrack(wired).includes("pitch"))) {
			gesture = { kind: "orbit", client: { x: event.clientX, y: event.clientY }, yaw: p.yaw, pitch: p.pitch, fields: null };
		}
	});
	stage.addEventListener("pointermove", (event) => {
		if (!gesture) {
			stage.style.cursor = stage.firstElementChild && endAt(point(event)) ? "ew-resize" : "grab";
			return;
		}
		if (gesture.kind === "fold") {
			const at = point(event);
			const { axis } = gesture;
			const moved = ((at.x - gesture.at.x) * axis.x + (at.y - gesture.at.y) * axis.y) / (axis.x ** 2 + axis.y ** 2 || 1);
			gesture.value = Math.round(foldForSpan(untrack(inputs).length, (gesture.half + moved) * 2) * 1000) / 1000;
			edit("fold", gesture.value, true);
		} else {
			const yaw = gesture.yaw - (event.clientX - gesture.client.x) * TURN;
			const pitch = Math.max(-89, Math.min(89, gesture.pitch + (event.clientY - gesture.client.y) * TURN));
			const round = (value) => Math.round(value * 10) / 10;
			// Kept within ±180 so the field stays readable however far it has spun.
			gesture.fields = free({ yaw: round(((((yaw + 180) % 360) + 360) % 360) - 180), pitch: round(pitch) });
			if (Object.keys(gesture.fields).length) editFields(gesture.fields, true);
		}
	});
	const release = () => {
		if (!gesture) return;
		const done = gesture;
		gesture = null;
		if (done.kind === "fold") edit("fold", done.value, false);
		else if (done.fields && Object.keys(done.fields).length) editFields(done.fields, false);
	};
	stage.addEventListener("pointerup", release);
	stage.addEventListener("pointercancel", release);

	// The wheel zooms; a run of notches is one edit once the wheel has been still a moment.
	let wheel = null;
	stage.addEventListener(
		"wheel",
		(event) => {
			event.preventDefault();
			if (untrack(wired).includes("zoom")) return;
			const zoom = wheel?.zoom ?? untrack(inputs).zoom;
			const next = Math.round(Math.max(0.05, zoom * Math.exp(-Math.max(-100, Math.min(100, event.deltaY)) * 0.002)) * 1000) / 1000;
			clearTimeout(wheel?.timer);
			wheel = {
				zoom: next,
				timer: setTimeout(() => {
					wheel = null;
					edit("zoom", next, false);
				}, 250),
			};
			edit("zoom", next, true);
		},
		{ passive: false },
	);

	const reset = () => {
		const fields = free(DEFAULTS);
		if (Object.keys(fields).length) editFields(fields, false);
	};
	onCleanup(() => clearTimeout(wheel?.timer));

	return h(
		"div.accordion",
		stage,
		h("div.accordion-bar", [
			h("span", () => `${result()?.outputs?.panels ?? 0} panels · fold ${Math.round((inputs().fold ?? 0) * 100)}%`),
			h("button", { onClick: reset }, "Reset view"),
		]),
	);
}
