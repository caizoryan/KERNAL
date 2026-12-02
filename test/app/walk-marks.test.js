import { test } from "node:test";
import assert from "node:assert/strict";
import { walkMarks, groupMatrix } from "../../app/renderers/walk-marks.js";
import { renderSVG } from "../../app/renderers/svg.js";
import { drawMarks } from "../../app/renderers/canvas.js";

const svgOf = (marks) => renderSVG(marks, { width: 100, height: 50 });
const body = (svg) => svg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "");

test("walkMarks brackets groups and opacity as layers around their children, in order", () => {
	const seen = [];
	walkMarks([{ type: "circle", x: 1, y: 2, radius: 3 }, { type: "group", x: 5, y: 6, marks: [{ type: "rect", x: 0, y: 0, width: 1, height: 1, opacity: 0.5 }] }], {
		enter: (layer) => seen.push(["enter", layer.opacity, layer.matrix]),
		exit: () => seen.push(["exit"]),
		leaf: (mark) => seen.push([mark.type]),
	});
	assert.deepEqual(seen, [["circle"], ["enter", undefined, [1, 0, 0, 1, 5, 6]], ["enter", 0.5, undefined], ["rect"], ["exit"], ["exit"]]);
});

test("a group's matrix: translate to origin, rotate, scale, translate back", () => {
	assert.deepEqual(groupMatrix({ x: 10, y: 20 }), [1, 0, 0, 1, 10, 20]);
	assert.deepEqual(groupMatrix({ scale: 2, originX: 5, originY: 5 }), [2, 0, 0, 2, -5, -5]);
	const [a, b, c, d, e, f] = groupMatrix({ rotation: 90 });
	assert.deepEqual([a, c, e, f].map((n) => Math.round(n)), [0, -1, 0, 0]);
	assert.deepEqual([b, d].map((n) => Math.round(n)), [1, 0]);
});

test("SVG: shapes with fill, stroke and dash", () => {
	assert.equal(svgOf([{ type: "circle", x: 10, y: 20, radius: 5, fill: "red" }]), '<svg xmlns="http://www.w3.org/2000/svg" width="100pt" height="50pt" viewBox="0 0 100 50"><circle cx="10" cy="20" r="5" fill="red" stroke="none"/></svg>');
	assert.equal(body(svgOf([{ type: "rect", x: 1, y: 2, width: 3, height: 4, cornerRadius: 2, stroke: "blue", strokeWeight: 2, strokeStyle: [4, 2] }])), '<rect x="1" y="2" width="3" height="4" rx="2" fill="none" stroke="blue" stroke-width="2" stroke-dasharray="4 2"/>');
	assert.equal(body(svgOf([{ type: "line", points: [{ x: 0, y: 0 }, { x: 5, y: 5 }], stroke: "black", strokeWeight: 1, fill: "red" }])), '<polyline points="0,0 5,5" fill="none" stroke="black" stroke-width="1"/>');
	assert.equal(body(svgOf([{ type: "polygon", points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] }])), "");
	assert.equal(body(svgOf([{ type: "path", d: "M0 0L5 5", x: 3, y: 4, fill: "green", fillRule: "evenodd" }])), '<path d="M0 0L5 5" transform="translate(3 4)" fill="green" fill-rule="evenodd" stroke="none"/>');
});

test("SVG: groups carry their matrix, opacity and clip; marks of an unknown type draw nothing", () => {
	const out = body(svgOf([{ type: "group", x: 10, y: 5, opacity: 0.5, clip: [[{ type: "rect", x: 0, y: 0, width: 4, height: 4 }]], marks: [{ type: "circle", x: 1, y: 1, radius: 1 }, { type: "mystery" }] }]));
	assert.equal(out, '<clipPath id="clip-1"><rect x="0" y="0" width="4" height="4" fill="none" stroke="none"/></clipPath><g opacity="0.5" transform="matrix(1 0 0 1 10 5)" clip-path="url(#clip-1)"><circle cx="1" cy="1" r="1" fill="none" stroke="none"/></g>');
});

test("SVG: text is wrapped to its width, one <text> per line, and escaped", () => {
	const out = body(svgOf([{ type: "text", text: "a<b c", x: 2, y: 10, width: 6, fontSize: 10, fill: "black" }]));
	assert.equal(out, '<text x="2" y="18" font-size="10" font-family="sans-serif" fill="black">a&lt;b</text><text x="2" y="28" font-size="10" font-family="sans-serif" fill="black">c</text>');
});

// A 2D context that records its calls.
function fakeContext() {
	const calls = [];
	const record = (name) => (...args) => calls.push([name, ...args]);
	const ctx = new Proxy({ globalAlpha: 1, measureText: (text) => ({ width: text.length * 5 }) }, { get: (target, key) => (key in target ? target[key] : record(key)), set: (target, key, value) => ((target[key] = value), calls.push(["set", key, value]), true) });
	return { ctx, calls };
}

test("canvas smoke: group transform and clip bracket the child's drawing; a path draws through Path2D", () => {
	globalThis.Path2D = class { constructor(d) { this.d = d; } addPath() {} moveTo() {} lineTo() {} arc() {} roundRect() {} closePath() {} };
	globalThis.DOMMatrix = class { translate() { return this; } };
	const { ctx, calls } = fakeContext();
	drawMarks(ctx, [{ type: "group", x: 10, y: 5, clip: [{ type: "rect", x: 0, y: 0, width: 4, height: 4 }], marks: [{ type: "rect", x: 1, y: 2, width: 3, height: 4, fill: "red" }, { type: "path", d: "M0 0", fill: "blue" }] }]);
	const names = calls.map((call) => call[0]);
	assert.deepEqual(calls[0], ["save"]);
	assert.deepEqual(calls[1], ["transform", 1, 0, 0, 1, 10, 5]);
	assert.equal(names[2], "clip");
	assert.ok(calls.some((call) => call[0] === "roundRect" && call[1] === 1 && call[2] === 2 && call[3] === 3 && call[4] === 4));
	assert.ok(calls.some((call) => call[0] === "set" && call[1] === "fillStyle" && call[2] === "red"));
	assert.ok(calls.some((call) => call[0] === "fill" && call[1] instanceof Path2D && call[1].d === "M0 0"));
	assert.equal(names.at(-1), "restore");
	assert.equal(names.filter((name) => name === "save").length, names.filter((name) => name === "restore").length);
});
