// The Frame display: a canvas on the node that redraws whenever its marks or size change.
// One point is one CSS pixel at 100% zoom.

import h from "solid-js/h";
import { createEffect } from "solid-js";
import { renderMarks } from "../renderers/canvas.js";

export function FrameDisplay({ data, result }) {
	const canvas = document.createElement("canvas");
	createEffect(() => {
		const { width, height } = data();
		canvas.style.width = `${width}px`;
		canvas.style.height = `${height}px`;
		renderMarks(canvas, result()?.outputs?.marks ?? [], { width, height, scale: devicePixelRatio });
	});
	return h("div.frame", canvas);
}
