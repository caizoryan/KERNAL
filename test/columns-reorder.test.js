import { test } from "node:test";
import assert from "node:assert/strict";
import { applyTransaction } from "./support/frozen-operations.js";
import { orderedEdges } from "../core/edge-order.js";
import { reorderWires, wireEdges } from "../core/edits.js";
import { dropIndex, moveIndex } from "../components/columns.js";

// Three rects into one columns node, plus a muted wire and a wire from a source that gave nothing.
const doc = () => ({
	nodes: { a: { component: "rect", data: {} }, b: { component: "rect", data: {} }, c: { component: "rect", data: {} }, m: { component: "rect", data: {} }, z: { component: "rect", data: {} }, col: { component: "columns", data: {} } },
	edges: {
		ea: { from: { node: "a", output: "marks" }, to: { node: "col", input: "marks" }, order: "a" },
		em: { from: { node: "m", output: "marks" }, to: { node: "col", input: "marks" }, order: "b", muted: true },
		eb: { from: { node: "b", output: "marks" }, to: { node: "col", input: "marks" }, order: "c" },
		ez: { from: { node: "z", output: "marks" }, to: { node: "col", input: "marks" }, order: "d" },
		ec: { from: { node: "c", output: "marks" }, to: { node: "col", input: "marks" }, order: "e" },
	},
});
const results = { a: { outputs: { marks: [] } }, b: { outputs: { marks: [] } }, c: { outputs: { marks: [] } }, m: { outputs: { marks: [] } }, z: { outputs: {} } };
const into = (document) => orderedEdges(document.edges).map(([id]) => id);

test("a wire is an edge that delivers a value, unmuted, in edge order", () => {
	assert.deepEqual(wireEdges(doc(), results, "col", "marks"), ["ea", "eb", "ec"]);
});

test("reordering wires moves only them; the other edges keep their places", () => {
	const document = doc();
	const wires = wireEdges(document, results, "col", "marks");
	const { operations } = reorderWires(document, wires, [2, 0, 1]);
	assert.deepEqual(into(applyTransaction(document, { operations })), ["ec", "em", "ea", "ez", "eb"]);
	assert.deepEqual(reorderWires(document, wires, [0, 1, 2]).operations, [], "no change, no operations");
});

test("a dragged column lands past each neighbour whose middle it crosses", () => {
	const columns = [0, 110, 220].map((left) => ({ left, width: 100 }));
	assert.equal(dropIndex(columns, 0, 0), 0);
	assert.equal(dropIndex(columns, 0, 59), 0, "not yet past b's middle");
	assert.equal(dropIndex(columns, 0, 111), 1);
	assert.equal(dropIndex(columns, 0, 400), 2);
	assert.equal(dropIndex(columns, 2, -230), 0);
	assert.deepEqual(moveIndex(3, 0, 2), [1, 2, 0]);
	assert.deepEqual(moveIndex(3, 2, 0), [2, 0, 1]);
});
