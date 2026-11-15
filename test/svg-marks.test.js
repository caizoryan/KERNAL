import { test } from "node:test";
import assert from "node:assert/strict";
import { svgMarks, parseTransform, parseXML } from "../core/svg-marks.js";
import { renderSVG } from "../app/renderers/svg.js";
import { markShapes } from "../core/mark-rings.js";

const close = (actual, expected) => actual.forEach((v, i) => assert.ok(Math.abs(v - expected[i]) < 1e-9, `${actual} ≠ ${expected}`));

test("XML: comments, doctypes and CDATA are skipped, prefixes dropped, entities decoded", () => {
	const tree = parseXML('<?xml version="1.0"?><!DOCTYPE svg><!-- hi --><svg:svg><a xlink:href="#x" title="a &amp; b"/><style><![CDATA[.a{fill:red}]]></style></svg:svg>');
	const [svg] = tree.children;
	assert.equal(svg.name, "svg");
	assert.deepEqual(svg.children[0].attrs, { href: "#x", title: "a & b" });
	assert.equal(svg.children[1].text, ".a{fill:red}");
});

test("the viewBox comes from the root, else its width and height, else 100 square", () => {
	assert.deepEqual(svgMarks('<svg viewBox="5 6 200 50" width="10"/>').viewBox, { x: 5, y: 6, width: 200, height: 50 });
	assert.deepEqual(svgMarks('<svg width="40px" height="20"/>').viewBox, { x: 0, y: 0, width: 40, height: 20 });
	assert.deepEqual(svgMarks("<svg/>").viewBox, { x: 0, y: 0, width: 100, height: 100 });
	assert.deepEqual(svgMarks("<p>no</p>"), { marks: [], viewBox: null });
});

test("each shape becomes its mark, filled black by default", () => {
	const { marks } = svgMarks(`<svg>
		<path d="M0 0L10 0L10 10Z"/>
		<rect x="1" y="2" width="3" height="4" rx="1"/>
		<circle cx="5" cy="6" r="2"/>
		<line x1="0" y1="0" x2="5" y2="5" stroke="blue"/>
		<polygon points="0,0 10,0 5,8"/>
		<polyline points="0 0 5 5 10 0" fill="none" stroke="red" stroke-width="2"/>
		<ellipse cx="10" cy="10" rx="4" ry="2"/>
	</svg>`);
	const plain = { fill: "black", stroke: null, strokeWeight: 1 };
	assert.deepEqual(marks.slice(0, 5), [
		{ type: "path", d: "M0 0L10 0L10 10Z", x: 0, y: 0, ...plain },
		{ type: "rect", x: 1, y: 2, width: 3, height: 4, cornerRadius: 1, ...plain },
		{ type: "circle", x: 5, y: 6, radius: 2, ...plain },
		{ type: "line", points: [{ x: 0, y: 0 }, { x: 5, y: 5 }], stroke: "blue", strokeWeight: 1 },
		{ type: "polygon", points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 8 }], ...plain },
	]);
	assert.deepEqual(marks[5], { type: "path", d: "M0 0L5 5L10 0", x: 0, y: 0, fill: null, stroke: "red", strokeWeight: 2 });
	assert.equal(marks[6].type, "path");
	assert.match(marks[6].d, /^M6 10A4 2 0 1 0 14 10A4 2/);
	assert.equal(marks.length, 7);
});

test("styles inherit from groups, and a <style> sheet and style attribute override attributes", () => {
	const { marks } = svgMarks(`<svg>
		<style>.cls-1 { fill: #f00; stroke: green } rect#big, .thick { stroke-width: 3 } g > rect { fill: purple }</style>
		<g fill="blue" stroke-linecap="round">
			<circle r="1"/>
			<circle class="cls-1" r="1" fill="yellow"/>
			<rect id="big" class="cls-1 thick" width="1" height="1" style="fill: orange"/>
			<path d="M0 0" fill="none" stroke="black" stroke-dasharray="4 2" fill-rule="evenodd"/>
		</g>
	</svg>`);
	assert.equal(marks[0].fill, "blue");
	assert.equal(marks[0].lineCap, "round");
	assert.deepEqual([marks[1].fill, marks[1].stroke], ["#f00", "green"]);
	assert.deepEqual([marks[2].fill, marks[2].stroke, marks[2].strokeWeight], ["orange", "green", 3]);
	assert.deepEqual(marks[3].strokeStyle, [4, 2]);
	assert.equal(marks[3].fillRule, undefined, "no fill, so no rule");
	assert.equal(svgMarks('<svg><path d="M0 0" fill-rule="evenodd"/></svg>').marks[0].fillRule, "evenodd");
});

test("unpainted, hidden and non-drawing elements make nothing", () => {
	const { marks } = svgMarks(`<svg>
		<defs><circle id="c" r="5" fill="red"/></defs><title>t</title><clipPath><rect width="1" height="1"/></clipPath>
		<rect width="1" height="1" fill="none"/>
		<g display="none"><rect width="1" height="1"/></g>
		<rect width="1" height="1" visibility="hidden"/>
		<rect width="0" height="1"/>
		<text>hi</text>
	</svg>`);
	assert.deepEqual(marks, []);
});

test("transforms become a group's matrix; opacity a mark's or group's opacity", () => {
	const { marks } = svgMarks(`<svg>
		<rect width="2" height="2" transform="translate(10 20) scale(2)" opacity="0.5"/>
		<g transform="rotate(90)" opacity="0.25"><circle r="1" fill-opacity="0.5"/></g>
	</svg>`);
	assert.deepEqual(marks[0], { type: "group", matrix: [2, 0, 0, 2, 10, 20], opacity: 0.5, marks: [{ type: "rect", x: 0, y: 0, width: 2, height: 2, fill: "black", stroke: null, strokeWeight: 1 }] });
	close(marks[1].matrix, [0, 1, -1, 0, 0, 0]);
	assert.equal(marks[1].opacity, 0.25);
	assert.equal(marks[1].marks[0].opacity, 0.5);
});

test("transform lists compose left to right, and rotate takes a centre", () => {
	close(parseTransform("translate(5) scale(2, 3)"), [2, 0, 0, 3, 5, 0]);
	close(parseTransform("rotate(180 10 10)"), [-1, 0, 0, -1, 20, 20]);
	close(parseTransform("matrix(1,2,3,4,5,6)"), [1, 2, 3, 4, 5, 6]);
	assert.equal(parseTransform("translate(0 0)"), null);
});

test("use draws its target by id, moved by x/y, and never loops", () => {
	const { marks } = svgMarks(`<svg>
		<defs><symbol id="s"><circle r="1"/></symbol><g id="loop"><use href="#loop"/></g></defs>
		<use xlink:href="#s" x="5" y="6" fill="red"/>
		<use href="#loop"/>
	</svg>`);
	assert.deepEqual(marks, [{ type: "group", matrix: [1, 0, 0, 1, 5, 6], marks: [{ type: "circle", x: 0, y: 0, radius: 1, fill: "red", stroke: null, strokeWeight: 1 }] }]);
});

test("currentColor and gradients fall back to black, or to the given fallback", () => {
	const { marks } = svgMarks('<svg><circle r="1" fill="currentColor"/><circle r="1" fill="url(#g)"/><circle r="1" fill="url(#g) red"/></svg>');
	assert.deepEqual(marks.map((m) => m.fill), ["black", "black", "red"]);
});

test("the marks render and read as shapes downstream", () => {
	const { marks } = svgMarks('<svg viewBox="0 0 10 10"><path d="M0 0H10V10Z" fill-rule="evenodd"/><rect x="1" y="1" width="2" height="2"/></svg>');
	assert.match(renderSVG(marks, { width: 10, height: 10 }), /fill-rule="evenodd"/);
	assert.equal(markShapes(marks, 1).length, 2);
});
