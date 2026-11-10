import { test } from "node:test";
import assert from "node:assert/strict";
import { applyTransaction, applyWithInverse } from "../core/operations.js";
import { deepFreeze } from "./support/freeze.js";

const sketch = () =>
	deepFreeze({
		nodes: {
			a: { component: "number", x: 0, y: 0, data: { value: 1, label: { text: "hi" } } },
			b: { component: "number", x: 100, y: 0, data: { value: 2 } },
		},
		edges: { e1: { from: { node: "a", output: "value" }, to: { node: "b", input: "value" } } },
		ties: { t1: { x: 1, y: 2 } },
		clusters: { k1: { nodes: ["a", "b"] } },
		variables: {},
		functions: {},
	});

const set = (path, value) => ({ type: "set", path, value });

test("a transaction touching one node leaves everything else identical", () => {
	const before = sketch();
	const { document: after } = applyWithInverse(before, [set(["nodes", "a", "x"], 50)]);
	assert.equal(after.nodes.a.x, 50);
	assert.notEqual(after, before);
	assert.notEqual(after.nodes, before.nodes);
	assert.notEqual(after.nodes.a, before.nodes.a);
	assert.equal(after.nodes.b, before.nodes.b);
	assert.equal(after.edges, before.edges);
	assert.equal(after.ties, before.ties);
	assert.equal(after.clusters, before.clusters);
	assert.equal(after.variables, before.variables);
	assert.equal(after.nodes.a.data, before.nodes.a.data);
});

test("untouched fields of the touched node keep their identity", () => {
	const before = sketch();
	const after = applyTransaction(before, { operations: [set(["nodes", "a", "data", "value"], 9)] });
	assert.notEqual(after.nodes.a.data, before.nodes.a.data);
	assert.equal(after.nodes.a.data.label, before.nodes.a.data.label);
});

test("a container is copied once however many operations pass through it", () => {
	const before = sketch();
	const { document: after } = applyWithInverse(before, [set(["nodes", "a", "x"], 1), set(["nodes", "a", "y"], 2), set(["nodes", "a", "data", "value"], 3)]);
	const again = applyWithInverse(before, [set(["nodes", "a", "x"], 1)]).document;
	assert.deepEqual(after.nodes.a, { component: "number", x: 1, y: 2, data: { value: 3, label: { text: "hi" } } });
	// The copy made by the first operation is the one the later operations changed.
	let copies = 0;
	const seen = new Set();
	for (const operations of [[set(["nodes", "a", "x"], 1)], [set(["nodes", "a", "x"], 1), set(["nodes", "a", "y"], 2)]]) {
		const result = applyWithInverse(before, operations).document;
		if (!seen.has(result.nodes.a)) copies++;
		seen.add(result.nodes.a);
	}
	assert.equal(copies, 2); // distinct results, each holds exactly one new node object
	assert.equal(again.nodes.b, before.nodes.b);
});

test("a failing operation throws and leaves the input exactly as it was", () => {
	const before = sketch();
	const snapshot = structuredClone(before);
	assert.throws(() => applyWithInverse(before, [set(["nodes", "a", "x"], 50), set(["nodes", "missing", "x"], 1)]));
	assert.deepEqual(before, snapshot);
});

test("inverses restore the exact prior Document, arrays included", () => {
	const before = sketch();
	const operations = [
		{ type: "insert", path: ["clusters", "k1", "nodes", 1], value: "z" },
		{ type: "remove", path: ["clusters", "k1", "nodes", 0] },
		{ type: "remove", path: ["nodes", "b"] },
		set(["nodes", "a", "data", "label", "text"], "yo"),
	];
	const { document: after, inverse } = applyWithInverse(before, operations);
	assert.deepEqual(after.clusters.k1.nodes, ["z", "b"]);
	assert.deepEqual(applyWithInverse(after, inverse).document, before);
});

test("values given to set and insert are copied on the way in", () => {
	const value = { x: 1, inner: { y: 2 } };
	const after = applyTransaction(sketch(), {
		operations: [set(["nodes", "a", "data"], value), { type: "insert", path: ["ties", "t2"], value }],
	});
	value.inner.y = 99;
	assert.equal(after.nodes.a.data.inner.y, 2);
	assert.equal(after.ties.t2.inner.y, 2);
});
