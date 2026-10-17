// SVG renderer: turns marks (in points) into an SVG document string. DOM-free.
// The SVG's size is in pt, so an exported file prints at the marks' true size.

import { layoutText } from "./text-layout.js";

const draw = {
	circle: ({ x, y, radius, ...style }) => element("circle", { cx: x, cy: y, r: radius, ...paint(style) }),

	rect: ({ x, y, width, height, ...style }) => element("rect", { x, y, width, height, ...paint(style) }),

	line: ({ points, stroke, strokeWeight }) =>
		element("polyline", {
			points: points.map((p) => `${p.x},${p.y}`).join(" "),
			...paint({ fill: null, stroke, strokeWeight }),
		}),

	text: (mark, measure) =>
		layoutText(mark, measure)
			.map(({ text, x, y }) =>
				element(
					"text",
					{
						x,
						y,
						"font-size": mark.fontSize,
						"font-family": mark.fontFamily,
						"dominant-baseline": "text-before-edge",
						fill: mark.fill ?? "none",
					},
					escape(text),
				),
			)
			.join(""),

	image: ({ src, x, y, width }) => element("image", { href: src, x, y, width }),

	group: ({ x, y, rotation, scale, marks }, measure) =>
		element("g", { transform: `translate(${x} ${y}) rotate(${rotation}) scale(${scale})` }, drawAll(marks, measure)),
};

function paint({ fill, stroke, strokeWeight }) {
	const hasStroke = stroke != null && strokeWeight > 0;
	return {
		fill: fill ?? "none",
		stroke: hasStroke ? stroke : "none",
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
	return marks.map((mark) => draw[mark.type]?.(mark, measure) ?? "").join("");
}

// Without a measure (outside a browser), text width is estimated at half an em per character.
const estimate = (text, fontString) => text.length * parseFloat(fontString) * 0.5;

export function renderSVG(marks, { width, height, measure = estimate }) {
	return element(
		"svg",
		{ xmlns: "http://www.w3.org/2000/svg", width: `${width}pt`, height: `${height}pt`, viewBox: `0 0 ${width} ${height}` },
		drawAll(marks, measure),
	);
}
