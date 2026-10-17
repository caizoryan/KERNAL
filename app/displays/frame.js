// The Frame display: draws the Frame's marks through the renderer its node data names. It
// redraws on the Clock's next frame, and only when its marks, size or renderer change: a Frame
// fed by nothing time-based stays still while the Clock plays. One point is one CSS pixel at
// 100% zoom.
// Its buttons export the marks as SVG, or as PNG/JPEG at the Frame's DPI.

import h from "solid-js/h";
import { createEffect, createMemo } from "solid-js";
import { clock } from "../clock.js";
import { renderMarks, exportRaster, measureWith } from "../renderers/canvas.js";
import { renderSVG } from "../renderers/svg.js";

const measure = measureWith(document.createElement("canvas").getContext("2d"));

const renderers = {
	canvas(surface, marks, { width, height }) {
		const canvas = document.createElement("canvas");
		// An image the marks need redraws them when it arrives, on the Clock's next frame.
		const draw = () => renderMarks(canvas, marks, { width, height, scale: devicePixelRatio, redraw });
		const redraw = () => clock.next(draw);
		draw();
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

const NO_MARKS = [];

export function FrameDisplay({ data, result }) {
	const surface = document.createElement("div");
	// Evaluation keeps a node's result object while the node is clean, so this memo changes only
	// when the marks do.
	const marks = createMemo(() => result()?.outputs?.marks ?? NO_MARKS);
	// Moving or editing the node elsewhere leaves this unchanged, so it doesn't redraw.
	const look = createMemo(
		() => {
			const { renderer, width, height } = data();
			return { renderer, width, height };
		},
		undefined,
		{ equals: (a, b) => a.renderer === b.renderer && a.width === b.width && a.height === b.height },
	);
	const draw = () => {
		const { renderer, width, height } = look();
		(renderers[renderer] ?? renderers.canvas)(surface, marks(), { width, height });
	};

	createEffect(() => {
		look();
		marks();
		clock.next(draw);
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
