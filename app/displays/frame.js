// The Frame display: draws the Frame's marks through the renderer its node data names, and
// redraws whenever its marks, size or renderer change. One point is one CSS pixel at 100% zoom.
// Its buttons export the marks as SVG, or as PNG/JPEG at the Frame's DPI.

import h from "solid-js/h";
import { createEffect } from "solid-js";
import { renderMarks, exportRaster, measureWith } from "../renderers/canvas.js";
import { renderSVG } from "../renderers/svg.js";

const measure = measureWith(document.createElement("canvas").getContext("2d"));

const renderers = {
	canvas(surface, marks, { width, height }) {
		const canvas = document.createElement("canvas");
		const redraw = () => renderMarks(canvas, marks, { width, height, scale: devicePixelRatio, redraw });
		redraw();
		canvas.style.width = `${width}px`;
		canvas.style.height = `${height}px`;
		surface.replaceChildren(canvas);
	},

	svg(surface, marks, { width, height }) {
		surface.innerHTML = renderSVG(marks, { width, height, measure });
		const svg = surface.firstChild;
		svg.style.width = `${width}px`;
		svg.style.height = `${height}px`;
	},
};

export function FrameDisplay({ data, result }) {
	const surface = document.createElement("div");
	const marks = () => result()?.outputs?.marks ?? [];

	createEffect(() => {
		const { renderer, width, height } = data();
		(renderers[renderer] ?? renderers.canvas)(surface, marks(), { width, height });
	});

	const exportAs = async (format) => {
		const { width, height, dpi } = data();
		const blob =
			format === "svg"
				? new Blob([renderSVG(marks(), { width, height, measure })], { type: "image/svg+xml" })
				: await exportRaster(marks(), { width, height, dpi, type: `image/${format}` });
		download(blob, `frame.${format === "jpeg" ? "jpg" : format}`);
	};

	return h(
		"div.frame",
		surface,
		h(
			"div.frame-exports",
			["svg", "png", "jpeg"].map((format) => h("button", { onClick: () => exportAs(format) }, format.toUpperCase())),
		),
	);
}

function download(blob, filename) {
	const url = URL.createObjectURL(blob);
	const link = Object.assign(document.createElement("a"), { href: url, download: filename });
	link.click();
	URL.revokeObjectURL(url);
}
