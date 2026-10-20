import test from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../core/evaluate.js";
import * as dither from "../components/dither/dither.js";

test("a dither node outputs a handle and no marks where there is no WebGL", () => {
	const document = { nodes: { d: { component: "dither", data: {} } }, edges: {} };
	const { d } = evaluate(document, { dither });
	assert.deepEqual(d.outputs.marks, []);
	assert.equal(typeof d.outputs.handle.mount, "function");
	assert.equal(d.outputs.handle.hit({ x: 10, y: 10 }), true);
	assert.equal(d.outputs.handle.hit({ x: 400, y: 10 }), false);
});

test("the pattern is a choice among the dither matrices", () => {
	assert.deepEqual(dither.schema.pattern.options, ["bayer2", "bayer4", "bayer8", "noise"]);
});
