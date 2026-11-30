import { test } from "node:test";
import assert from "node:assert/strict";
import { gradientGeometry, isGradient, parseGradient } from "../core/gradient.js";
import { renderSVG } from "../app/renderers/svg.js";
import { fitExpressionValue } from "../core/expression.js";

test("a linear gradient reads its angle and spreads unplaced stops", () => {
	assert.deepEqual(parseGradient("linear-gradient(90deg, red, rgb(0, 0, 255) 50%, #0f0)"), {
		type: "linear",
		angle: 90,
		stops: [
			{ colour: "red", offset: 0 },
			{ colour: "rgb(0, 0, 255)", offset: 0.5 },
			{ colour: "#0f0", offset: 1 },
		],
	});
	assert.equal(parseGradient("linear-gradient(red, blue)").angle, 180);
	assert.equal(parseGradient("linear-gradient(to left, red, blue)").angle, 270);
	assert.equal(parseGradient("linear-gradient(0.25turn, red, blue)").angle, 90);
	assert.deepEqual(parseGradient("linear-gradient(to top right, red, blue)").corner, [1, -1]);
	assert.deepEqual(parseGradient("linear-gradient(red, white 20%, blue, black)").stops.map((s) => Math.round(s.offset * 1000) / 1000), [0, 0.2, 0.6, 1]);
	assert.deepEqual(parseGradient("linear-gradient(red 10% 30%, blue)").stops.map((s) => s.offset), [0.1, 0.3, 1]);
});

test("a radial gradient drops its shape words", () => {
	const gradient = parseGradient("radial-gradient(circle at center, white, black)");
	assert.equal(gradient.type, "radial");
	assert.deepEqual(gradient.stops.map((s) => s.colour), ["white", "black"]);
});

test("solid colours and broken gradients are not gradients", () => {
	assert.equal(isGradient("red"), false);
	assert.equal(parseGradient("red"), null);
	assert.equal(parseGradient("linear-gradient(red)"), null);
	assert.equal(parseGradient("linear-gradient(90deg, red, )"), null);
});

test("the gradient line runs through the box centre, long enough to reach its corners", () => {
	const box = { left: 0, top: 0, right: 200, bottom: 100 };
	const round = (g) => Object.fromEntries(Object.entries(g).map(([k, v]) => [k, Math.round(v * 1000) / 1000 + 0]));
	assert.deepEqual(round(gradientGeometry(parseGradient("linear-gradient(90deg, red, blue)"), box)), { x1: 0, y1: 50, x2: 200, y2: 50 });
	assert.deepEqual(round(gradientGeometry(parseGradient("linear-gradient(red, blue)"), box)), { x1: 100, y1: 0, x2: 100, y2: 100 });
	// "to bottom right" on a 2:1 box: the line is perpendicular to the other diagonal (top right to
	// bottom left), and the bottom right corner sits level with its end.
	const { x1, y1, x2, y2 } = gradientGeometry(parseGradient("linear-gradient(to bottom right, red, blue)"), box);
	const [dx, dy] = [x2 - x1, y2 - y1];
	assert.ok(Math.abs(dx * -200 + dy * 100) < 1e-9);
	assert.ok(Math.abs((200 - x2) * dx + (100 - y2) * dy) < 1e-9);
	assert.deepEqual(round(gradientGeometry(parseGradient("radial-gradient(red, blue)"), box)), { cx: 100, cy: 50, r: round({ r: Math.hypot(200, 100) / 2 }).r });
});

test("the SVG renderer paints a gradient fill from defs, laid over the mark's box", () => {
	const svg = renderSVG([{ type: "rect", x: 10, y: 20, width: 100, height: 50, fill: "linear-gradient(90deg, red, blue)", stroke: null, strokeWeight: 1 }], { width: 200, height: 200 });
	assert.match(svg, /<defs><linearGradient id="(gradient-\d+)" gradientUnits="userSpaceOnUse" x1="10" y1="45" x2="110" y2="45"><stop offset="0" stop-color="red"\/><stop offset="1" stop-color="blue"\/><\/linearGradient><\/defs>/);
	const id = svg.match(/linearGradient id="(gradient-\d+)"/)[1];
	assert.ok(svg.includes(`fill="url(#${id})"`));
});

test("an Expression can fill a colour input with a gradient", () => {
	assert.deepEqual(fitExpressionValue("radial-gradient(red, blue)", "colour"), { value: "radial-gradient(red, blue)" });
});

test("the gradient component outputs a gradient its renderers can read", async () => {
	const gradient = await import("../components/gradient/gradient.js");
	const { evaluate } = await import("../core/evaluate.js");
	const run = (data) => evaluate({ nodes: { g: { component: "gradient", data } }, edges: {} }, { gradient }).g.outputs.gradient;
	assert.equal(run({}), "linear-gradient(90deg, #264653, #e9c46a)");
	assert.equal(run({ type: "radial", from: "white", via: "red", to: "black" }), "radial-gradient(white, red, black)");
	assert.equal(run({ angle: 45, to: null }), "#264653");
	assert.deepEqual(parseGradient(run({ angle: 45, via: "red" })).stops.map((s) => s.offset), [0, 0.5, 1]);
	assert.deepEqual(parseGradient(run({ via: "red", viaAt: 30 })).stops.map((s) => s.offset), [0, 0.3, 1]);
	assert.equal(run({ via: "red", viaAt: 50 }), "linear-gradient(90deg, #264653, red, #e9c46a)");
});

test("the gradient component takes any number of middle stops, set in order of position", async () => {
	const gradient = await import("../components/gradient/gradient.js");
	const { evaluate } = await import("../core/evaluate.js");
	const run = (data) => evaluate({ nodes: { g: { component: "gradient", data } }, edges: {} }, { gradient }).g.outputs.gradient;
	const out = run({ from: "white", to: "black", via: "red", viaAt: 30, stops: [{ colour: "blue", at: 70 }, { colour: "green", at: 10 }, { at: 40 }] });
	assert.equal(out, "linear-gradient(90deg, white, green 10%, red 30%, blue 70%, black)");
	assert.deepEqual(parseGradient(out).stops.map((s) => s.offset), [0, 0.1, 0.3, 0.7, 1]);
	// Stops alone, without via; a missing position is halfway, kept explicit when there are several.
	assert.equal(run({ from: "white", to: "black", stops: [{ colour: "red" }, { colour: "blue", at: 80 }] }), "linear-gradient(90deg, white, red 50%, blue 80%, black)");
	assert.equal(run({ from: "white", to: "black", stops: [{ colour: "red" }] }), "linear-gradient(90deg, white, red, black)");
});
