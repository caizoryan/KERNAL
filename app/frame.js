// A Frame's picture: its marks drawn on a canvas (app/renderers/canvas.js) at the Frame's size on white paper.
// Used by the Board; `framePicture` is also what the viewer RPC exports.

import { createRenderEffect, onCleanup } from "solid-js";
import { el } from "./ui/el.js";
import { FrameTools } from "./frame-tools.js";
import { FrameStage } from "./frame-handles.js";
import { renderSVG } from "./renderers/svg.js";
import { renderMarks } from "./renderers/canvas.js";

export const FRAME = "core/frame";

// What a Frame node shows, from an evaluation: { width, height, background, marks }, or null if it has not evaluated.
export function framePicture(evaluation, id) {
	const result = evaluation?.results[id];
	if (!result?.data) return null;
	const { width, height, background, renderer, dpi } = { ...result.data, ...result.inputs }; // wired and Expression values count, as for any input
	return { width, height, background, renderer, dpi, marks: result.outputs?.marks ?? [] };
}

// Whether two pictures draw the same: a Frame redraws only when its size, paper or marks (by identity: early cut-off keeps them) change.
export const samePicture = (a, b) => a.width === b.width && a.height === b.height && a.background === b.background && a.renderer === b.renderer && a.dpi === b.dpi && a.marks === b.marks;

// picture() -> framePicture's answer, as a memo with `samePicture` so it redraws only when it differs.
// Redraws coalesce to once per animation frame, and async image redraws carry a token so stale frames never overwrite newer ones.
export function FrameDisplay({ picture, store, evaluation, id, backdrop = false, scale: stageScale }) {
	const canvas = el("canvas.frame-display");
	const svg = el("div.frame-svg");
	const image = el("div.frame-image", canvas, svg);
	let pending = 0;
	let gen = 0;
	const draw = (pic, token) => {
		if (token !== gen) return;
		const { width, height, background, marks, renderer } = pic;
		const isSVG = renderer === "svg";
		canvas.hidden = isSVG;
		svg.hidden = !isSVG;
		if (isSVG) {
			Object.assign(svg.style, { width: `${width}px`, height: `${height}px`, background });
			svg.innerHTML = renderSVG(marks, { width, height });
			return;
		}
		const scale = Math.max(1, globalThis.devicePixelRatio ?? 1);
		Object.assign(canvas.style, { width: `${width}px`, height: `${height}px` });
		renderMarks(canvas, marks, { width, height, scale, background, redraw: () => schedule(pic, token) });
	};
	const schedule = (pic, token) => {
		if (typeof globalThis.requestAnimationFrame !== "function") return draw(pic, token);
		if (pending) globalThis.cancelAnimationFrame(pending);
		pending = globalThis.requestAnimationFrame(() => {
			pending = 0;
			draw(pic, token);
		});
	};
	createRenderEffect(() => schedule(picture(), ++gen));
	onCleanup(() => {
		gen++;
		if (pending && typeof globalThis.cancelAnimationFrame === "function") globalThis.cancelAnimationFrame(pending);
		pending = 0;
	});
	if (!store) return canvas;
	const stage = FrameStage({ canvas: image, picture, store, evaluation, id, scale: stageScale });
	return backdrop ? stage : el("div.frame-picture", stage, FrameTools({ id, picture, store }));
}
