import test from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../core/evaluate.js";
import * as duotone from "../components/duotone-dither/duotone-dither.js";

test("a duotone dither node outputs a handle and no marks where there is no WebGL", () => {
	const document = { nodes: { d: { component: "duotone-dither", data: {} } }, edges: {} };
	const { d } = evaluate(document, { "duotone-dither": duotone });
	assert.deepEqual(d.outputs.marks, []);
	assert.equal(typeof d.outputs.handle.mount, "function");
});

test("the two colours are inputs and share the dither's patterns", () => {
	assert.equal(duotone.inputs.shadow.kind, "colour");
	assert.equal(duotone.inputs.highlight.kind, "colour");
	assert.deepEqual(duotone.schema.pattern.options, ["bayer2", "bayer4", "bayer8", "noise"]);
});
