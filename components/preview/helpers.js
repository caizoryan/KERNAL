// Shared by the preview Displays of text, rect, circle and line: the node's look at a fixed size,
// whatever the mark's real size. They read the node's resolved inputs (edge-fed values where wired,
// node data otherwise), so a wired colour shows what the node receives and updates as it changes.
// This folder has no component of its own, so the loader skips it.

import { createEffect } from "solid-js";
import { parseGradient, gradientGeometry } from "../../core/gradient.js";

export const SIZE = 48;
const NS = "http://www.w3.org/2000/svg";

// Resolved value of a field: what the Transform received where an edge feeds it, else node data.
export const received = (result, data, field) => (result()?.wired?.includes(field) ? result().inputs?.[field] : data()[field]);
export const paint = (value) => (value == null || value === "" ? "none" : value);

// A colour as a CSS colour a preview can use where a gradient won't do (text, `inverse`): a
// gradient gives its first stop.
export const solid = (value) => parseGradient(value)?.stops[0].colour ?? value;

// A colour as an SVG paint for `element`'s `attribute` ("fill" or "stroke") in a preview `svg`: a
// gradient becomes a gradient element in the svg's defs, laid over the element's own box. One per
// element and attribute, replaced as the value changes.
let previewGradients = 0;
export function svgPaint(svg, element, attribute, value) {
	const key = `gradient${attribute}`;
	element[key]?.remove();
	element[key] = null;
	const gradient = parseGradient(value);
	if (!gradient) return element.setAttribute(attribute, paint(value));
	const made = document.createElementNS(NS, gradient.type === "radial" ? "radialGradient" : "linearGradient");
	made.id = `preview-gradient-${++previewGradients}`;
	made.setAttribute("gradientUnits", "objectBoundingBox");
	for (const [name, number] of Object.entries(gradientGeometry(gradient, { left: 0, top: 0, right: 1, bottom: 1 }))) made.setAttribute(name, number);
	for (const { colour, offset } of gradient.stops) {
		const stop = document.createElementNS(NS, "stop");
		stop.setAttribute("offset", offset);
		stop.setAttribute("stop-color", colour);
		made.append(stop);
	}
	const defs = svg.querySelector(":scope > defs") ?? svg.insertBefore(document.createElementNS(NS, "defs"), svg.firstChild);
	defs.append(made);
	element[key] = made;
	element.setAttribute(attribute, `url(#${made.id})`);
}

// The opposite of a CSS colour (each channel flipped), as hex, so a preview's text always stands out
// from its background. Any CSS colour works, names included: a canvas resolves it. Null for none.
let context;
export function inverse(colour) {
	if (paint(colour) === "none") return null;
	context ??= document.createElement("canvas").getContext("2d");
	context.fillStyle = "#000";
	context.fillStyle = colour;
	const hex = context.fillStyle; // "#rrggbb", or "rgba(r, g, b, a)" for a translucent colour
	const [r, g, b] = hex.startsWith("#") ? [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) : hex.match(/[\d.]+/g).map(Number);
	return `#${[r, g, b].map((channel) => (255 - channel).toString(16).padStart(2, "0")).join("")}`;
}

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
			svgPaint(svg, mark, "stroke", received(result, data, "stroke"));
			mark.setAttribute("stroke-width", 2);
			if (shape.filled) svgPaint(svg, mark, "fill", received(result, data, "fill"));
		};
		createEffect(apply);
		return svg;
	};
}
