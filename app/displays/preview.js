// Preview Displays for text, rect, circle and line: the node's look at a fixed size, whatever
// the mark's real size. They read the node's resolved inputs (edge-fed values where wired, node
// data otherwise), so a wired colour shows what the node receives and updates as it changes.

import h from "solid-js/h";
import { createEffect } from "solid-js";

const SIZE = 48;
const NS = "http://www.w3.org/2000/svg";

// Resolved value of a field: what the Transform received where an edge feeds it, else node data.
const received = (result, data, field) => (result()?.wired?.includes(field) ? result().inputs?.[field] : data()[field]);
const paint = (value) => (value == null || value === "" ? "none" : value);

function Preview(shape) {
	return function PreviewDisplay({ data, result }) {
		const svg = document.createElementNS(NS, "svg");
		svg.setAttribute("class", "preview");
		svg.setAttribute("viewBox", `0 0 ${SIZE} ${SIZE}`);
		svg.setAttribute("width", SIZE);
		svg.setAttribute("height", SIZE);
		const mark = document.createElementNS(NS, shape.tag);
		svg.append(mark);
		for (const [attribute, value] of Object.entries(shape.fixed)) mark.setAttribute(attribute, value);
		const apply = () => {
			mark.setAttribute("stroke", paint(received(result, data, "stroke")));
			mark.setAttribute("stroke-width", 2);
			if (shape.filled) mark.setAttribute("fill", paint(received(result, data, "fill")));
		};
		createEffect(apply);
		return svg;
	};
}

export const CirclePreviewDisplay = Preview({ tag: "circle", filled: true, fixed: { cx: 24, cy: 24, r: 18 } });
export const RectPreviewDisplay = Preview({ tag: "rect", filled: true, fixed: { x: 6, y: 10, width: 36, height: 28 } });
export const LinePreviewDisplay = Preview({ tag: "line", filled: false, fixed: { x1: 6, y1: 40, x2: 42, y2: 8 } });

export function TextPreviewDisplay({ data, result }) {
	const el = h("div.preview", {
		style: () => ({
			"font-family": received(result, data, "fontFamily") || "sans-serif",
			color: paint(received(result, data, "fill")) === "none" ? "transparent" : received(result, data, "fill"),
			"font-size": `${SIZE / 2}px`,
		}),
	}, "Aa")();
	return el;
}
