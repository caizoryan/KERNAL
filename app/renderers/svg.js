// SVG backend for walkMarks: marks (in points) to an SVG document string. DOM-free.
// The SVG's size is in pt, so an exported file prints at the marks' true size.

import { walkMarks, styleOf, pointsOf } from "./walk-marks.js";
import { layoutPlainText, estimateWidth } from "./plain-text.js";

const escape = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const element = (name, attributes, children) => {
	const attrs = Object.entries(attributes)
		.filter(([, value]) => value !== undefined)
		.map(([key, value]) => ` ${key}="${escape(value)}"`)
		.join("");
	return children === undefined ? `<${name}${attrs}/>` : `<${name}${attrs}>${children}</${name}>`;
};
const list = (points) => points.map(({ x, y }) => `${x},${y}`).join(" ");

function paint(mark) {
	const { fill, stroke, strokeWeight, lineJoin, lineCap, strokeStyle, fillRule } = styleOf(mark);
	return {
		fill: fill ?? "none",
		"fill-rule": fill != null && fillRule === "evenodd" ? "evenodd" : undefined,
		stroke: stroke ?? "none",
		"stroke-width": stroke != null ? strokeWeight : undefined,
		"stroke-linejoin": lineJoin,
		"stroke-linecap": lineCap,
		"stroke-dasharray": strokeStyle?.length ? strokeStyle.join(" ") : undefined,
	};
}

// `layout(mark, measure)` lays a text mark out as [{ text, x, baseline }]; `measure(text, font)` gives its width.
function shape(mark, { layout, measure }) {
	switch (mark.type) {
		case "circle":
			return element("circle", { cx: mark.x, cy: mark.y, r: mark.radius, ...paint(mark) });
		case "rect":
			return element("rect", { x: mark.x, y: mark.y, width: mark.width, height: mark.height, rx: mark.cornerRadius > 0 ? mark.cornerRadius : undefined, ...paint(mark) });
		case "line":
			return pointsOf(mark).length ? element("polyline", { points: list(mark.points), ...paint({ ...mark, fill: null }) }) : "";
		case "quad":
		case "polygon":
			return pointsOf(mark).length ? element("polygon", { points: list(pointsOf(mark)), ...paint(mark) }) : "";
		case "path":
			return mark.d ? element("path", { d: mark.d, transform: mark.x || mark.y ? `translate(${mark.x ?? 0} ${mark.y ?? 0})` : undefined, ...paint(mark) }) : "";
		case "text":
			return layout(mark, measure)
				.map((line) => element("text", { x: line.x, y: line.baseline, "font-size": mark.fontSize ?? 12, "font-family": mark.fontFamily ?? "sans-serif", "font-weight": mark.fontWeight, "font-style": mark.fontStyle === "italic" ? "italic" : undefined, fill: mark.fill ?? "none" }, escape(line.text)))
				.join("");
		case "image":
			return element("image", { href: mark.src, x: mark.x, y: mark.y, width: mark.width, height: mark.height });
		default:
			return "";
	}
}

export function renderSVG(marks, { width, height, measure = estimateWidth, layout = layoutPlainText }) {
	let clips = 0; // ids only need to be unique within the page; a counter per render gives that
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
				open += element("clipPath", { id }, layer.clip.map((clip) => shape(clip, { layout, measure })).join(""));
				attributes = { ...attributes, "clip-path": `url(#${id})` };
			}
			out[out.length - 1] += open + element("g", attributes, inner);
		},
		leaf(mark) {
			out[out.length - 1] += shape(mark, { layout, measure });
		},
	};
	walkMarks(marks, backend);
	return element("svg", { xmlns: "http://www.w3.org/2000/svg", width: `${width}pt`, height: `${height}pt`, viewBox: `0 0 ${width} ${height}` }, out[0]);
}
