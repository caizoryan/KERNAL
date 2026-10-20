import test from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../core/evaluate.js";
import * as mask from "../components/mask.js";

test("a mask node outputs no marks where there is no WebGL", () => {
	const document = { nodes: { m: { component: "mask", data: {} } }, edges: {} };
	const { m } = evaluate(document, { mask });
	assert.equal(m.error, undefined);
	assert.deepEqual(m.outputs.marks, []);
	assert.deepEqual(m.inputs, { marks: [], mask: [], width: 300, height: 300 });
});
