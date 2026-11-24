import test from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../core/evaluate.js";
import * as grain from "../components/grain/grain.js";

test("a grain node passes Handles through and outputs no marks where there is no WebGL", () => {
	const document = { nodes: { g: { component: "grain", data: {} } }, edges: {} };
	const { g } = evaluate(document, { grain });
	assert.deepEqual(g.outputs.marks, []);
	assert.equal(g.ownHandle, undefined, "it has no Handle of its own; those of the marks it receives pass through it (ADR 0028)");
});

