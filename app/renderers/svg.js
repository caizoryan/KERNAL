// SVG renderer: turns marks (in points) into an SVG document string. DOM-free.
// The SVG's size is in pt, so an exported file prints at the marks' true size.

import { colour } from "./colour.js";
import { parseGradient, gradientGeometry } from "../../core/gradient.js";
import { markBounds } from "../../core/handles.js";
import { sourceToDataURL, heightOf } from "../../core/bitmap.js";
import { layoutText } from "./text-layout.js";

const draw = {
	circle: (mark) => element("circle", { cx: mark.x, cy: mark.y, r: mark.radius, ...paint(mark, markBounds(mark)) }),

	rect: (mark) => {
		const { x, y, width, height, cornerRadius } = mark;
		return element("rect", { x, y, width, height, ...(cornerRadius > 0 && { rx: cornerRadius }), ...paint(mark, markBounds(mark)) });
	},

	line: (mark) =>
		element("polyline", {
			points: mark.points.map((p) => `${p.x},${p.y}`).join(" "),
			...paint({ ...mark, fill: null }, markBounds(mark)),
		}),

	quad: ({ points = [], ...style }) =>
		points.length < 4
			? ""
			: element("polygon", {
					points: points
						.slice(0, 4)
						.map((p) => `${p.x},${p.y}`)
						.join(" "),
					...paint(style, markBounds({ type: "quad", points: points.slice(0, 4) })),
			  }),

	polygon: ({ points = [], ...style }) =>
		points.length < 3 ? "" : element("polygon", { points: points.map((p) => `${p.x},${p.y}`).join(" "), ...paint(style, markBounds({ type: "polygon", points })) }),

	path: ({ d, x = 0, y = 0, ...style }) =>
		// The path's own box, before its translate: the gradient sits in the path's user space.
		!d ? "" : element("path", { d, ...((x || y) && { transform: `translate(${x} ${y})` }), ...paint(style, markBounds({ type: "path", d })) }),

	// One <text> per line, written at the line's baseline (never dominant-baseline, which
	// browsers and editors read differently). A mark with Runs gets a <tspan> per segment, each
	// with its own x, font and fill.
	text: (mark, measure) => {
		const styled = Array.isArray(mark.runs) && mark.runs.length > 0;
		const { lines } = layoutText(mark, measure);
		const box = textBox(mark, lines);
		return lines.map(({ baseline, segments }) =>
				element(
					"text",
					{
						x: segments[0].x,
						y: baseline,
						"font-size": mark.fontSize ?? 12,
						"font-family": mark.fontFamily ?? "sans-serif",
						...(mark.fontWeight != null && { "font-weight": mark.fontWeight }),
						...(mark.fontStyle === "italic" && { "font-style": "italic" }),
						fill: paintOf(mark.fill, box) ?? "none",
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
											fill: paintOf(segment.fill, box) ?? "none",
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

// `box` is the mark's { left, top, right, bottom } in its own user space, where a gradient fill or
// stroke is laid.
function paint({ fill, stroke, strokeWeight, lineJoin, lineCap, strokeStyle, fillRule }, box) {
	const hasStroke = stroke != null && strokeWeight > 0;
	return {
		fill: paintOf(fill, box) ?? "none",
		...(fillRule === "evenodd" && fill != null && { "fill-rule": "evenodd" }),
		stroke: hasStroke ? paintOf(stroke, box) : "none",
		...(lineJoin && { "stroke-linejoin": lineJoin }),
		...(lineCap && { "stroke-linecap": lineCap }),
		...(strokeStyle && { "stroke-dasharray": strokeStyle.join(" ") }),
		...(hasStroke && { "stroke-width": strokeWeight }),
	};
}

// A colour as an SVG paint: a CSS colour as it is, a gradient as url(#…) of a gradient element added
// to the page's defs. A gradient on a mark with no box paints its first stop's colour.
let gradients = 0;
let defs = [];
function paintOf(value, box) {
	const gradient = parseGradient(value);
	if (!gradient) return colour(value);
	if (!box) return gradient.stops[0].colour;
	const id = `gradient-${++gradients}`;
	const stops = gradient.stops.map(({ colour: stopColour, offset }) => element("stop", { offset, "stop-color": stopColour })).join("");
	const geometry = gradientGeometry(gradient, box);
	defs.push(element(gradient.type === "radial" ? "radialGradient" : "linearGradient", { id, gradientUnits: "userSpaceOnUse", ...geometry }, stops));
	return `url(#${id})`;
}

// The box a text's laid-out lines cover: from the first line's top (an em above its baseline) to the
// last line's baseline, across its segments.
function textBox(mark, lines) {
	const size = mark.fontSize ?? 12;
	const segments = lines.flatMap((line) => line.segments);
	if (!segments.length) return null;
	return {
		left: Math.min(...lines.map((line) => line.x)),
		right: Math.max(...lines.map((line) => line.x + line.width)),
		top: lines[0].baseline - size,
		bottom: lines.at(-1).baseline,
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
	defs = [];
	const body = drawAll(marks, measure);
	const head = defs.length ? element("defs", {}, defs.join("")) : "";
	defs = [];
	return element(
		"svg",
		{ xmlns: "http://www.w3.org/2000/svg", width: `${width}pt`, height: `${height}pt`, viewBox: `0 0 ${width} ${height}` },
		head + body
	);
}
