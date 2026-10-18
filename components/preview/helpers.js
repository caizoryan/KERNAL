// Shared by the preview Displays of text, rect, circle and line: the node's look at a fixed size,
// whatever the mark's real size. They read the node's resolved inputs (edge-fed values where wired,
// node data otherwise), so a wired colour shows what the node receives and updates as it changes.
// This folder has no component of its own, so the loader skips it.

import { createEffect } from "solid-js";

export const SIZE = 48;
const NS = "http://www.w3.org/2000/svg";

// Resolved value of a field: what the Transform received where an edge feeds it, else node data.
export const received = (result, data, field) => (result()?.wired?.includes(field) ? result().inputs?.[field] : data()[field]);
export const paint = (value) => (value == null || value === "" ? "none" : value);

export function Preview(shape) {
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
