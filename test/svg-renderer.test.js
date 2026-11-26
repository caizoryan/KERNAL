import { test } from "node:test";
import assert from "node:assert/strict";
import { renderSVG } from "../app/renderers/svg.js";

test("an SVG is sized in points and a group's transform wraps its children", () => {
	const marks = [
		{
			type: "group",
			x: 100,
			y: 50,
			rotation: 90,
			scale: 2,
			marks: [{ type: "circle", x: 0, y: 0, radius: 10, fill: null, stroke: "black", strokeWeight: 1 }],
		},
	];

	const svg = renderSVG(marks, { width: 300, height: 200 });

	assert.match(svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="300pt" height="200pt" viewBox="0 0 300 200">/);
	assert.ok(
		svg.includes(
			'<g transform="translate(100 50) rotate(90) scale(2)"><circle cx="0" cy="0" r="10" fill="none" stroke="black" stroke-width="1"/></g>'
		)
	);
	assert.ok(svg.endsWith("</svg>"));
});

test("rect, line and image marks become their SVG elements", () => {
	const marks = [
		{ type: "rect", x: 10, y: 20, width: 30, height: 40, fill: "red", stroke: null, strokeWeight: 1 },
		{
			type: "line",
			points: [
				{ x: 0, y: 0 },
				{ x: 72, y: 36 },
				{ x: 0, y: 36 },
			],
			stroke: "blue",
			strokeWeight: 2,
		},
		{ type: "image", x: 1, y: 2, width: 144, src: "/a.png?x=1&y=2" },
	];

	const svg = renderSVG(marks, { width: 300, height: 300 });

	assert.ok(svg.includes('<rect x="10" y="20" width="30" height="40" fill="red" stroke="none"/>'));
	assert.ok(svg.includes('<polyline points="0,0 72,36 0,36" fill="none" stroke="blue" stroke-width="2"/>'));
	assert.ok(svg.includes('<image href="/a.png?x=1&amp;y=2" x="1" y="2" width="144"/>'));
});

test("text wraps to its box width, one line every `leading` points from the first baseline, escaped", () => {
	const measure = (text) => text.length * 10;
	measure.ascent = () => 8;
	const marks = [
		{
			type: "text",
			x: 5,
			y: 6,
			width: 100,
			height: 100,
			text: "aaaa bbbb cccc & d",
			fontSize: 10,
			leading: 12,
			fontFamily: "serif",
			fill: "black",
		},
	];

	const svg = renderSVG(marks, { width: 300, height: 300, measure });

	assert.ok(svg.includes('<text x="5" y="14" '));
	assert.ok(svg.includes(">aaaa bbbb</text>"));
	assert.ok(svg.includes('<text x="5" y="26" '));
	assert.ok(svg.includes(">cccc &amp; d</text>"));
});

test("legacy groups, quad polygons and unboxed words render with valid coordinates and CMYK colours", () => {
	const svg = renderSVG(
		[
			{
				type: "group",
				marks: [
					{
						type: "quad",
						points: [
							{ x: 0, y: 0 },
							{ x: 20, y: 0 },
							{ x: 15, y: 10 },
							{ x: 0, y: 10 },
							{ x: 99, y: 99 },
						],
						fill: [0, 100, 100, 0],
						stroke: "black",
						strokeWeight: 2,
						lineJoin: "round",
					},
					{
						type: "text",
						text: "word\nnext",
						x: 4,
						y: 5,
						fontSize: 10,
						fontFamily: "serif",
						fill: [100, 0, 0, 0],
						fontWeight: 600,
						opacity: 0.4,
					},
				],
			},
		],
		{ width: 100, height: 100 }
	);
	assert.doesNotMatch(svg, /NaN|undefined|Infinity/);
	assert.match(svg, /translate\(0 0\) rotate\(0\) scale\(1\)/);
	assert.match(svg, /<polygon points="0,0 20,0 15,10 0,10" fill="rgb\(255, 0, 0\)"/);
	assert.match(svg, /stroke-linejoin="round"/);
	assert.match(svg, /y="13"/); // first baseline: y 5 + 0.8em ascent
	assert.match(svg, /y="23"/); // one leading below
	assert.match(svg, /font-weight="600"/);
	assert.match(svg, /opacity="0.4"/);
	assert.match(svg, /fill="rgb\(0, 255, 255\)"/);
});

test("a polygon closes through all its points, and a group scales each axis by scaleX and scaleY", () => {
	const svg = renderSVG(
		[
			{
				type: "group",
				x: 10,
				y: 20,
				rotation: 0,
				scale: 2,
				scaleX: 0.5,
				marks: [
					{
						type: "polygon",
						points: [
							{ x: 0, y: 0 },
							{ x: 10, y: 0 },
							{ x: 15, y: 5 },
							{ x: 10, y: 10 },
							{ x: 0, y: 10 },
							{ x: -5, y: 5 },
						],
						fill: "red",
						stroke: null,
					},
					{ type: "polygon", points: [{ x: 0, y: 0 }, { x: 1, y: 1 }], fill: "red" },
				],
			},
		],
		{ width: 100, height: 100 }
	);
	assert.ok(svg.includes('<g transform="translate(10 20) rotate(0) scale(1 2)">'));
	assert.ok(svg.includes('<polygon points="0,0 10,0 15,5 10,10 0,10 -5,5" fill="red" stroke="none"/>'));
	assert.equal(svg.match(/<polygon/g).length, 1, "fewer than three points draw nothing");
});

test("a centred text mark lines up the middle of each line on x", () => {
	const measure = (text) => text.length * 10;
	measure.ascent = () => 8;
	const svg = renderSVG([{ type: "text", text: "abcd", x: 50, y: 0, align: "center", fill: "black" }], { width: 100, height: 100, measure });
	assert.ok(svg.includes('<text x="30" y="8" '));
});

test("a path mark draws its d moved by (x, y), and a group's clip keeps its children inside the clip's shapes", () => {
	const square = { type: "path", d: "M0 0h10v10h-10z", x: 5, y: 0, fill: "red", stroke: null, strokeWeight: 1 };
	const svg = renderSVG(
		[
			{ type: "path", d: "M0 0A10 10 0 0 1 10 10", x: 0, y: 0, fill: null, stroke: "blue", strokeWeight: 2, lineCap: "round" },
			{ type: "group", x: 0, y: 0, clip: [square, { type: "text", text: "no" }], marks: [{ type: "circle", x: 0, y: 0, radius: 4, fill: "black" }] },
		],
		{ width: 100, height: 100 }
	);

	assert.ok(svg.includes('<path d="M0 0A10 10 0 0 1 10 10" fill="none" stroke="blue" stroke-linecap="round" stroke-width="2"/>'));
	const [, id] = svg.match(/<clipPath id="([^"]+)"><path d="M0 0h10v10h-10z" transform="translate\(5 0\)" fill="red" stroke="none"\/><\/clipPath>/);
	assert.ok(svg.includes(`<g clip-path="url(#${id})"><circle cx="0" cy="0" r="4" fill="black" stroke="none"/></g>`));
});
