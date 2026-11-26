// SVG renderer: turns marks (in points) into an SVG document string. DOM-free.
// The SVG's size is in pt, so an exported file prints at the marks' true size.

import { colour } from "./colour.js";
import { sourceToDataURL, heightOf } from "../../core/bitmap.js";
import { layoutText } from "./text-layout.js";

const draw = {
	circle: ({ x, y, radius, ...style }) => element("circle", { cx: x, cy: y, r: radius, ...paint(style) }),

	rect: ({ x, y, width, height, cornerRadius, ...style }) => element("rect", { x, y, width, height, ...(cornerRadius > 0 && { rx: cornerRadius }), ...paint(style) }),

	line: ({ points, stroke, strokeWeight, lineCap, lineJoin }) =>
		element("polyline", {
			points: points.map((p) => `${p.x},${p.y}`).join(" "),
			...paint({ fill: null, stroke, strokeWeight, lineCap, lineJoin }),
		}),

	quad: ({ points = [], ...style }) =>
		points.length < 4
			? ""
			: element("polygon", {
					points: points
						.slice(0, 4)
						.map((p) => `${p.x},${p.y}`)
						.join(" "),
					...paint(style),
			  }),

	polygon: ({ points = [], ...style }) =>
		points.length < 3 ? "" : element("polygon", { points: points.map((p) => `${p.x},${p.y}`).join(" "), ...paint(style) }),

	path: ({ d, x = 0, y = 0, ...style }) =>
		!d ? "" : element("path", { d, ...((x || y) && { transform: `translate(${x} ${y})` }), ...paint(style) }),

	// One <text> per line, written at the line's baseline (never dominant-baseline, which
	// browsers and editors read differently). A mark with Runs gets a <tspan> per segment, each
	// with its own x, font and fill.
	text: (mark, measure) => {
		const styled = Array.isArray(mark.runs) && mark.runs.length > 0;
		return layoutText(mark, measure)
			.lines.map(({ baseline, segments }) =>
				element(
					"text",
					{
						x: segments[0].x,
						y: baseline,
						"font-size": mark.fontSize ?? 12,
						"font-family": mark.fontFamily ?? "sans-serif",
						...(mark.fontWeight != null && { "font-weight": mark.fontWeight }),
						...(mark.fontStyle === "italic" && { "font-style": "italic" }),
						fill: colour(mark.fill) ?? "none",
					},
					styled
						? segments
								.filter((segment) => segment.text)
								.map((segment) =>
									element(
										"tspan",
										{
											x: segment.x,
											"font-size": segment.fontSize,
											"font-family": segment.fontFamily ?? "sans-serif",
											...(segment.fontWeight != null && { "font-weight": segment.fontWeight }),
											...(segment.fontStyle === "italic" && { "font-style": "italic" }),
											fill: colour(segment.fill) ?? "none",
										},
										escape(segment.text)
									)
								)
								.join("")
						: escape(segments.map((segment) => segment.text).join(""))
				)
			)
			.join("");
	},

	// A bitmap source is rasterised to a data URL here, because an SVG file needs bytes.
	image: (mark) =>
		mark.source
			? element("image", { href: sourceToDataURL(mark.source), x: mark.x, y: mark.y, width: mark.width, height: heightOf(mark) })
			: element("image", { href: mark.src, x: mark.x, y: mark.y, width: mark.width, ...(mark.height !== undefined && { height: mark.height }) }),

	group: ({ x = 0, y = 0, rotation = 0, scale = 1, scaleX, scaleY, originX = 0, originY = 0, matrix, clip, marks = [] }, measure) =>
		element(
			"g",
			{ transform: `translate(${x + originX} ${y + originY}) rotate(${rotation}) scale(${scaleX == null && scaleY == null ? scale : `${scale * (scaleX ?? 1)} ${scale * (scaleY ?? 1)}`})${originX || originY ? ` translate(${-originX} ${-originY})` : ""}${matrix ? ` matrix(${matrix.join(" ")})` : ""}` },
			clip ? clipped(clip.flat(Infinity), drawAll(marks, measure)) : drawAll(marks, measure)
		),
};

// A group's `clip`: its children drawn only where the clip marks' shapes are. A clipPath holds
// shapes only, so lines, text, images and groups add nothing to it. Ids only need to be unique
// within a page, which a counter gives.
let clips = 0;
const CLIP_SHAPES = new Set(["circle", "rect", "polygon", "quad", "path"]);
function clipped(clip, children) {
	const id = `clip-${++clips}`;
	const shapes = clip.filter((mark) => CLIP_SHAPES.has(mark.type)).map((mark) => draw[mark.type](mark)).join("");
	return element("clipPath", { id }, shapes) + element("g", { "clip-path": `url(#${id})` }, children);
}

function paint({ fill, stroke, strokeWeight, lineJoin, lineCap, strokeStyle, fillRule }) {
	const hasStroke = stroke != null && strokeWeight > 0;
	return {
		fill: colour(fill) ?? "none",
		...(fillRule === "evenodd" && fill != null && { "fill-rule": "evenodd" }),
		stroke: hasStroke ? colour(stroke) : "none",
		...(lineJoin && { "stroke-linejoin": lineJoin }),
		...(lineCap && { "stroke-linecap": lineCap }),
		...(strokeStyle && { "stroke-dasharray": strokeStyle.join(" ") }),
		...(hasStroke && { "stroke-width": strokeWeight }),
	};
}

function element(name, attributes, children) {
	const attrs = Object.entries(attributes)
		.map(([key, value]) => ` ${key}="${escape(String(value))}"`)
		.join("");
	return children === undefined ? `<${name}${attrs}/>` : `<${name}${attrs}>${children}</${name}>`;
}

function escape(text) {
	return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function drawAll(marks, measure) {
	return marks
		.map((mark) => {
			const rendered = draw[mark.type]?.(mark, measure) ?? "";
			return mark.opacity == null ? rendered : element("g", { opacity: mark.opacity }, rendered);
		})
		.join("");
}

// Without a measure (outside a browser), text width is estimated at half an em per character
// and the ascent at 0.8em.
const size = (fontString) => parseFloat(fontString.match(/([\d.]+)px/)?.[1] ?? "12");
const estimate = (text, fontString) => text.length * size(fontString) * 0.5;
estimate.ascent = (fontString) => size(fontString) * 0.8;

export function renderSVG(marks, { width, height, measure = estimate }) {
	return element(
		"svg",
		{ xmlns: "http://www.w3.org/2000/svg", width: `${width}pt`, height: `${height}pt`, viewBox: `0 0 ${width} ${height}` },
		drawAll(marks, measure)
	);
}
