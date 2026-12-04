// SVG backend for walkMarks: marks (in points) to an SVG document string. DOM-free.
// The SVG's size is in pt, so an exported file prints at the marks' true size.

import { colourCSS } from "../../sdk/colour.js";
import { gradientGeometry, parseGradient } from "../../sdk/gradient.js";
import { markBounds } from "../../sdk/geometry.js";
import { bitmapURL } from "../../sdk/media.js";
import { walkMarks, styleOf, pointsOf } from "./walk-marks.js";
import { layoutText, estimateWidth, measureWith } from "../../sdk/text-layout.js";

const escape = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const element = (name, attributes, children) => {
	const attrs = Object.entries(attributes)
		.filter(([, value]) => value !== undefined)
		.map(([key, value]) => ` ${key}="${escape(value)}"`)
		.join("");
	return children === undefined ? `<${name}${attrs}/>` : `<${name}${attrs}>${children}</${name}>`;
};
const list = (points) => points.map(({ x, y }) => `${x},${y}`).join(" ");

function paint(mark, colourAt) {
	const { fill, stroke, strokeWeight, lineJoin, lineCap, strokeStyle, fillRule } = styleOf(mark);
	return {
		fill: colourAt(fill, mark) ?? "none",
		"fill-rule": fill != null && fillRule === "evenodd" ? "evenodd" : undefined,
		stroke: colourAt(stroke, mark) ?? "none",
		"stroke-width": stroke != null ? strokeWeight : undefined,
		"stroke-linejoin": lineJoin,
		"stroke-linecap": lineCap,
		"stroke-dasharray": strokeStyle?.length ? strokeStyle.join(" ") : undefined,
	};
}

// Text uses the same styled segments as Canvas and the inline editor.
function shape(mark, measure, colourAt = colourCSS) {
	switch (mark.type) {
		case "circle":
			return element("circle", { cx: mark.x, cy: mark.y, r: mark.radius, ...paint(mark, colourAt) });
		case "rect":
			return element("rect", { x: mark.x, y: mark.y, width: mark.width, height: mark.height, rx: mark.cornerRadius > 0 ? mark.cornerRadius : undefined, ...paint(mark, colourAt) });
		case "line":
			return pointsOf(mark).length ? element("polyline", { points: list(mark.points), ...paint({ ...mark, fill: null }, colourAt) }) : "";
		case "quad":
		case "polygon":
			return pointsOf(mark).length ? element("polygon", { points: list(pointsOf(mark)), ...paint(mark, colourAt) }) : "";
		case "path":
			return mark.d ? element("path", { d: mark.d, transform: mark.x || mark.y ? `translate(${mark.x ?? 0} ${mark.y ?? 0})` : undefined, ...paint(mark, colourAt) }) : "";
		case "text":
			return layoutText(mark, measure).lines.flatMap((line) =>
				line.segments.map((piece) => element("text", { x: piece.x, y: line.baseline, "font-size": piece.fontSize, "font-family": piece.fontFamily ?? "sans-serif", "font-weight": piece.fontWeight, "font-style": piece.fontStyle === "italic" ? "italic" : undefined, "letter-spacing": piece.letterSpacing || undefined, fill: colourAt(piece.fill, mark) ?? "none", "xml:space": /^ | $| {2}/.test(piece.text) ? "preserve" : undefined }, escape(piece.text))),
			).join("");
		case "image":
			return element("image", { href: mark.src ?? bitmapURL(mark.source) ?? undefined, x: mark.x, y: mark.y, width: mark.width, height: mark.height });
		default:
			return "";
	}
}

const defaultMeasure = () => typeof document === "object" ? measureWith(document.createElement("canvas").getContext("2d")) : estimateWidth;

export function renderSVG(marks, { width, height, measure = defaultMeasure() }) {
	let clips = 0; // ids only need to be unique within the page; a counter per render gives that
	const defs = [];
	const colourAt = (value, mark) => {
		const gradient = parseGradient(value);
		if (!gradient) return colourCSS(value);
		const box = markBounds(mark.type === "path" ? { ...mark, x: 0, y: 0 } : mark);
		if (!box) return colourCSS(gradient.stops[0].colour);
		const id = `gradient-${defs.length + 1}`;
		const tag = gradient.type === "radial" ? "radialGradient" : "linearGradient";
		const stops = gradient.stops.map(({ colour, offset }) => element("stop", { offset, "stop-color": colourCSS(colour) })).join("");
		defs.push(element(tag, { id, gradientUnits: "userSpaceOnUse", ...gradientGeometry(gradient, box) }, stops));
		return `url(#${id})`;
	};
	const out = [""]; // out[depth]: markup of the layer being built
	const backend = {
		enter() {
			out.push("");
		},
		exit(layer) {
			const inner = out.pop();
			let open = "";
			let attributes = { opacity: layer.opacity, transform: layer.matrix ? `matrix(${layer.matrix.join(" ")})` : undefined };
			if (layer.clip) {
				const id = `clip-${++clips}`;
				open += element("clipPath", { id }, layer.clip.map((clip) => shape(clip, measure)).join(""));
				attributes = { ...attributes, "clip-path": `url(#${id})` };
			}
			out[out.length - 1] += open + element("g", attributes, inner);
		},
		leaf(mark) {
			out[out.length - 1] += shape(mark, measure, colourAt);
		},
	};
	walkMarks(marks, backend);
	return element("svg", { xmlns: "http://www.w3.org/2000/svg", width: `${width}pt`, height: `${height}pt`, viewBox: `0 0 ${width} ${height}` }, (defs.length ? element("defs", {}, defs.join("")) : "") + out[0]);
}
