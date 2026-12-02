// A Frame's picture: its marks drawn on a canvas (app/renderers/canvas.js) at the Frame's size on white paper.
// Used by the Board; `framePicture` is also what the viewer RPC exports.

import { createRenderEffect } from "solid-js";
import { el } from "./ui/el.js";
import { renderMarks } from "./renderers/canvas.js";

export const FRAME = "core/frame";

// What a Frame node shows, from an evaluation: { width, height, background, marks }, or null if it has not evaluated.
export function framePicture(evaluation, id) {
	const result = evaluation?.results[id];
	if (!result?.data) return null;
	const { width, height, background } = { ...result.data, ...result.inputs }; // wired and Expression values count, as for any input
	return { width, height, background, marks: result.outputs?.marks ?? [] };
}

// Whether two pictures draw the same: a Frame redraws only when its size, paper or marks (by identity: early cut-off keeps them) change.
export const samePicture = (a, b) => a.width === b.width && a.height === b.height && a.background === b.background && a.marks === b.marks;

// picture() -> framePicture's answer, as a memo with `samePicture` so it redraws only when it differs.
export function FrameDisplay({ picture }) {
	const canvas = el("canvas.frame-display");
	createRenderEffect(() => {
		const { width, height, background, marks } = picture();
		const scale = Math.max(1, globalThis.devicePixelRatio ?? 1);
		Object.assign(canvas.style, { width: `${width}px`, height: `${height}px` });
		renderMarks(canvas, marks, { width, height, scale, background, redraw: () => renderMarks(canvas, marks, { width, height, scale, background }) });
	});
	return canvas;
}
