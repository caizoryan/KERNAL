import { test } from "node:test";
import assert from "node:assert/strict";
import { applyTransaction } from "../core/operations.js";
import { removeNodes, copyNodes, pasteNodes, moveNodes, groupNodes } from "../core/edits.js";

// number a → circle b → frame c, plus a lone number d.
const sketch = () => ({
	nodes: {
		a: { component: "number", x: 0, y: 0, data: { value: 5 } },
		b: { component: "circle", x: 200, y: 0, data: {} },
		c: { component: "frame", x: 400, y: 0, data: {} },
		d: { component: "number", x: 0, y: 200, data: {} },
	},
	edges: {
		ab: { from: { node: "a", output: "value" }, to: { node: "b", input: "radius" } },
		bc: { from: { node: "b", output: "marks" }, to: { node: "c", input: "marks" } },
	},
	variables: {},
	functions: {},
});

test("deleting nodes removes them and every edge touching them, as one transaction", () => {
	const transaction = removeNodes(sketch(), ["b", "d"]);
	const after = applyTransaction(sketch(), transaction);

	assert.equal(transaction.name, "delete nodes");
	assert.deepEqual(Object.keys(after.nodes), ["a", "c"]);
	assert.deepEqual(after.edges, {});
});

test("pasting copied nodes adds offset copies with fresh ids, keeping only the edges between them", () => {
	const clipboard = copyNodes(sketch(), ["a", "b"]);
	let n = 0;
	const { transaction, ids } = pasteNodes(sketch(), clipboard, { dx: 50, dy: 50, newId: () => `new${++n}` });
	const after = applyTransaction(sketch(), transaction);

	assert.equal(transaction.name, "paste nodes");
	assert.deepEqual(ids, ["new1", "new2"]);
	assert.deepEqual(after.nodes.new1, { component: "number", x: 50, y: 50, data: { value: 5 } });
	assert.deepEqual(after.nodes.new2, { component: "circle", x: 250, y: 50, data: {} });
	const pastedEdges = Object.entries(after.edges).filter(([id]) => !(id in sketch().edges));
	assert.deepEqual(
		pastedEdges.map(([, edge]) => edge),
		[{ from: { node: "new1", output: "value" }, to: { node: "new2", input: "radius" } }],
	);
});

test("moving several nodes shifts each of them by the same amount, as one transaction", () => {
	const transaction = moveNodes(sketch(), ["a", "c"], 10, -20);
	const after = applyTransaction(sketch(), transaction);

	assert.equal(transaction.name, "move nodes");
	assert.deepEqual([after.nodes.a.x, after.nodes.a.y], [10, -20]);
	assert.deepEqual([after.nodes.c.x, after.nodes.c.y], [410, -20]);
	assert.deepEqual([after.nodes.b.x, after.nodes.b.y], [200, 0]);
});

test("grouping nodes makes a labelled cluster of them, and deleting a node drops it from its cluster", () => {
	const grouped = applyTransaction(sketch(), groupNodes(sketch(), ["a", "b"], { id: "k1" }));
	assert.deepEqual(grouped.clusters, { k1: { label: "Group", nodes: ["a", "b"] } });

	const afterDelete = applyTransaction(grouped, removeNodes(grouped, ["b"]));
	assert.deepEqual(afterDelete.clusters.k1.nodes, ["a"]);

	const afterDeletingAll = applyTransaction(afterDelete, removeNodes(afterDelete, ["a"]));
	assert.deepEqual(afterDeletingAll.clusters, {});
});
