import test from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../core/evaluate.js";
import * as colour from "../components/colour/colour.js";

test("a colour node outputs its hue, saturation and lightness as hex", () => {
	const run = (data) => evaluate({ nodes: { c: { component: "colour", data } }, edges: {} }, { colour }).c.outputs.colour;
	assert.equal(run({ h: 0, s: 100, l: 50 }), "#ff0000");
	assert.equal(run({ h: 120, s: 100, l: 25 }), "#008000");
	assert.equal(run({ h: 0, s: 0, l: 100 }), "#ffffff");
});

test("the swatches start with some colours and stay out of the Inspector", () => {
	assert.ok(colour.schema.swatches.default.length > 0);
	assert.ok(colour.schema.swatches.hidden && colour.schema.h.hidden);
});

test("a colour node's alpha makes an eight-digit hex, and a missing alpha is opaque", () => {
	const run = (data) => evaluate({ nodes: { c: { component: "colour", data } }, edges: {} }, { colour }).c.outputs.colour;
	assert.equal(run({ h: 0, s: 100, l: 50, a: 50 }), "#ff000080");
	assert.equal(run({ h: 0, s: 100, l: 50, a: 100 }), "#ff0000");
	assert.equal(run({ h: 0, s: 100, l: 50, a: null }), "#ff0000");
});
