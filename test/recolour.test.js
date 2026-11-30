import test from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../core/evaluate.js";
import * as recolour from "../components/recolour/recolour.js";
import * as intersections from "../components/intersections/intersections.js";
import * as swirl from "../components/swirl/swirl.js";
import * as colour from "../components/colour/colour.js";

const vectors = [
	{ type: "polygon", points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }], fill: "black" },
	{ type: "path", d: "M0 0L1 0L0 1Z" },
	{ type: "rect", x: 0, y: 0, width: 1, height: 1 },
];
const run = (marks, colours, data = {}) => recolour.transform({ marks: [marks], colour: colours, strokeWeight: 3 }, { fill: "white", stroke: "white", colourOrder: "ordered", ...data }).marks;

test("recolours vectors in order, using the same fill and stroke and the requested weight", () => {
	const original = structuredClone(vectors);
	const marks = run(vectors, ["red", "blue"]);
	assert.deepEqual(marks.map((m) => [m.fill, m.stroke, m.strokeWeight]), [["red", "red", 3], ["blue", "blue", 3], ["red", "red", 3]]);
	assert.deepEqual(vectors, original);
	assert.deepEqual(run(vectors, []).map((m) => m.fill), ["white", "white", "white"]);
});

test("fill and stroke are set separately, each from its own field or wired palette", () => {
	const recolourWith = (inputs, data) =>
		recolour.transform({ marks: [vectors], strokeWeight: 2, ...inputs }, { fill: "white", stroke: "white", colourOrder: "ordered", ...data }).marks;
	assert.deepEqual(recolourWith({}, { fill: "red", stroke: "blue" }).map((m) => [m.fill, m.stroke]), [["red", "blue"], ["red", "blue"], ["red", "blue"]]);
	assert.deepEqual(recolourWith({}, { fill: null, stroke: "black" }).map((m) => [m.fill, m.stroke]), [[null, "black"], [null, "black"], [null, "black"]]);
	assert.deepEqual(
		recolourWith({ fill: ["red", "green"], stroke: [] }, { stroke: "black" }).map((m) => [m.fill, m.stroke]),
		[["red", "black"], ["green", "black"], ["red", "black"]],
	);
	// The older single `colour` input fills in for whichever of fill and stroke is not wired.
	assert.deepEqual(
		recolourWith({ colour: ["red"], stroke: ["blue"] }, {}).map((m) => [m.fill, m.stroke]),
		[["red", "blue"], ["red", "blue"], ["red", "blue"]],
	);
});

test("groups retain their transforms, while nested vectors participate in the palette", () => {
	const image = { type: "image", src: "example" };
	const [group, third] = run([{ type: "group", x: 20, rotation: 30, marks: [vectors[0], image, vectors[1]] }, vectors[2]], ["red", "blue"]);
	assert.equal(group.x, 20);
	assert.equal(group.rotation, 30);
	assert.equal(group.marks[0].fill, "red");
	assert.deepEqual(group.marks[1], image);
	assert.equal(group.marks[2].fill, "blue");
	assert.equal(third.fill, "red");
});

test("random palette selection is stable", () => {
	const many = Array.from({ length: 30 }, () => vectors[0]);
	const ordered = run(many, ["red", "blue", "green"]);
	const random = run(many, ["red", "blue", "green"], { colourOrder: "random" });
	assert.notDeepEqual(random, ordered);
	assert.deepEqual(random, run(many, ["red", "blue", "green"], { colourOrder: "random" }));
});

test("swirl intersections can be recoloured through collected colour edges", () => {
	const nodes = {
		s: { component: "swirl", data: { content: "shape", width: 200, height: 60, spacing: 34, length: 100, showBackground: "no" } },
		i: { component: "intersections", data: {} },
		r: { component: "recolour", data: { strokeWeight: 4 } },
		a: { component: "colour", data: { h: 0, s: 100, l: 50 } },
		b: { component: "colour", data: { h: 240, s: 100, l: 50 } },
	};
	const edges = {
		e1: { from: { node: "s", output: "marks" }, to: { node: "i", input: "marks" } },
		e2: { from: { node: "i", output: "marks" }, to: { node: "r", input: "marks" } },
		e3: { from: { node: "a", output: "colour" }, to: { node: "r", input: "colour" } },
		e4: { from: { node: "b", output: "colour" }, to: { node: "r", input: "colour" } },
	};
	const result = evaluate({ nodes, edges }, { swirl, intersections, recolour, colour });
	assert.ok(result.r.outputs.marks.length >= 2);
	result.r.outputs.marks.forEach((mark, i) => {
		assert.equal(mark.fill, i % 2 ? "#0000ff" : "#ff0000");
		assert.equal(mark.stroke, mark.fill);
		assert.equal(mark.strokeWeight, 4);
	});
});
