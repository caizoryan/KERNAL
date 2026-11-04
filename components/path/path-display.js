// path's Display: its shape, scaled from the path's bounds to fit a 100×100 box, in its own
// stroke and fill. Its button exports the path as SVG at its true size, cropped to its bounds.
import h from "solid-js/h";
import { createEffect } from "solid-js";
import { markBounds } from "../../core/handles.js";
import { renderSVG } from "../../app/renderers/svg.js";
import { paint, received } from "../preview/helpers.js";

const SIZE = 100;
const PAD = 4; // keeps the stroke inside the box
const NS = "http://www.w3.org/2000/svg";

export function PathDisplay({ data, result }) {
	const svg = document.createElementNS(NS, "svg");
	svg.setAttribute("class", "preview path-preview");
	svg.setAttribute("viewBox", `0 0 ${SIZE} ${SIZE}`);
	svg.setAttribute("width", SIZE);
	svg.setAttribute("height", SIZE);
	const path = document.createElementNS(NS, "path");
	path.setAttribute("vector-effect", "non-scaling-stroke");
	path.setAttribute("stroke-width", 2);
	svg.append(path);
	createEffect(() => {
		const d = String(received(result, data, "d") ?? "");
		path.setAttribute("d", d);
		path.setAttribute("stroke", paint(received(result, data, "stroke")));
		path.setAttribute("fill", paint(received(result, data, "fill")));
		path.setAttribute("stroke-linecap", data().lineCap ?? "butt");
		path.setAttribute("stroke-linejoin", data().lineJoin ?? "miter");
		const box = markBounds({ type: "path", d, x: 0, y: 0 });
		if (!box) return path.removeAttribute("transform");
		const width = box.right - box.left || 1;
		const height = box.bottom - box.top || 1;
		const scale = (SIZE - 2 * PAD) / Math.max(width, height);
		const dx = (SIZE - width * scale) / 2 - box.left * scale;
		const dy = (SIZE - height * scale) / 2 - box.top * scale;
		path.setAttribute("transform", `translate(${dx} ${dy}) scale(${scale})`);
	});
	// The mark moved so its bounds, padded by half the stroke, start at the origin.
	const exportSVG = () => {
		const mark = result()?.outputs?.marks?.[0];
		const box = mark && markBounds({ ...mark, x: 0, y: 0 });
		if (!box) return;
		const pad = (mark.stroke ? (mark.strokeWeight ?? 1) : 0) / 2;
		const width = box.right - box.left + 2 * pad;
		const height = box.bottom - box.top + 2 * pad;
		const moved = { ...mark, x: pad - box.left, y: pad - box.top };
		download(new Blob([renderSVG([moved], { width, height })], { type: "image/svg+xml" }), "path.svg");
	};

	return h("div", svg, h("div.frame-exports", h("button", { onClick: exportSVG }, "SVG")));
}

function download(blob, filename) {
	const url = URL.createObjectURL(blob);
	const link = Object.assign(document.createElement("a"), { href: url, download: filename });
	link.click();
	URL.revokeObjectURL(url);
}
