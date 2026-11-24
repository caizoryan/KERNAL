import test from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../core/evaluate.js";
import * as dither from "../components/dither/dither.js";

test("a dither node passes Handles through and outputs no marks where there is no WebGL", () => {
	const document = { nodes: { d: { component: "dither", data: {} } }, edges: {} };
	const { d } = evaluate(document, { dither });
	assert.deepEqual(d.outputs.marks, []);
	assert.equal(d.ownHandle, undefined, "it has no Handle of its own; those of the marks it receives pass through it (ADR 0028)");
});

test("the pattern is a choice among the dither matrices", () => {
	assert.deepEqual(dither.schema.pattern.options, ["bayer2", "bayer4", "bayer8", "noise"]);
});
