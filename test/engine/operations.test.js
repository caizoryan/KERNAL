import { test } from "node:test";
import assert from "node:assert/strict";
import { applyTransaction, applyOperations } from "../../engine/index.js";
import * as A from "@automerge/automerge";
import { deepFreeze } from "../support/freeze.js";

const doc = () =>
	deepFreeze({
		nodes: { a: { component: "t/n", x: 0, y: 0, data: { value: 1, label: { text: "hi" } } }, b: { component: "t/n", x: 1, y: 0, data: { value: 2 } } },
		edges: { e1: { from: { node: "a", output: "value" }, to: { node: "b", input: "value" } } },
		list: [1, 2, 3],
	});
const set = (path, value) => ({ type: "set", path, value });

test("a transaction shares everything it did not touch and never mutates its input", () => {
	const before = doc();
	const { document: after } = applyOperations(before, [set(["nodes", "a", "x"], 50)]);
	assert.equal(after.nodes.a.x, 50);
	assert.equal(before.nodes.a.x, 0);
	assert.notEqual(after.nodes.a, before.nodes.a);
	assert.equal(after.nodes.b, before.nodes.b);
	assert.equal(after.edges, before.edges);
	assert.equal(after.nodes.a.data, before.nodes.a.data);
});

test("inverse undoes a mixed transaction exactly", () => {
	const before = doc();
	const ops = [set(["nodes", "a", "data", "value"], 9), { type: "insert", path: ["nodes", "c"], value: { component: "t/n", x: 0, y: 0, data: {} } }, { type: "remove", path: ["edges", "e1"] }, { type: "insert", path: ["list", 1], value: 9 }, { type: "remove", path: ["list", 0] }];
	const { document: after, inverse } = applyOperations(before, ops);
	assert.deepEqual(after.list, [9, 2, 3]);
	assert.ok(!("e1" in after.edges) && "c" in after.nodes);
	assert.deepEqual(applyTransaction(after, { operations: inverse }), before);
});

test("bad operations throw and leave the input alone", () => {
	const before = doc();
	assert.throws(() => applyTransaction(before, { operations: [set(["nodes", "zzz", "x"], 1)] }));
	assert.throws(() => applyTransaction(before, { operations: [{ type: "insert", path: ["nodes", "a"], value: {} }] }));
	assert.throws(() => applyTransaction(before, { operations: [{ type: "remove", path: ["nodes", "q"] }] }));
	assert.throws(() => applyTransaction(before, { operations: [{ type: "nope", path: ["nodes", "a"] }] }));
	assert.throws(() => applyTransaction(before, { operations: [set([], 1)] }));
	assert.equal(before.nodes.a.x, 0);
});

test("the same ops drive a mutable draft and give the same result and inverse", () => {
	const ops = [set(["nodes", "a", "x"], 7), { type: "insert", path: ["list", 0], value: { k: 1 } }, { type: "remove", path: ["edges", "e1"] }];
	const immutable = applyOperations(doc(), ops);
	const draft = structuredClone(doc());
	const mutable = applyOperations(draft, ops, { mutable: true });
	assert.equal(mutable.document, draft);
	assert.deepEqual(draft, immutable.document);
	assert.deepEqual(mutable.inverse, immutable.inverse);
	applyOperations(draft, mutable.inverse, { mutable: true });
	assert.deepEqual(draft, doc());
});

test("ops apply with mutable: true inside a real Automerge.change() draft, and the inverse restores it", () => {
	const ops = [set(["nodes", "a", "x"], 7), { type: "insert", path: ["list", 0], value: { k: 1 } }, { type: "remove", path: ["edges", "e1"] }, { type: "insert", path: ["nodes", "c"], value: { component: "t/n", x: 0, y: 0, data: {} } }];
	let inverse;
	const start = A.from(structuredClone(doc()));
	const changed = A.change(start, (draft) => {
		inverse = applyOperations(draft, ops, { mutable: true }).inverse;
	});
	assert.equal(changed.nodes.a.x, 7);
	assert.ok(!("e1" in changed.edges) && "c" in changed.nodes);
	assert.deepEqual(changed.list[0], { k: 1 });
	const restored = A.change(changed, (draft) => void applyOperations(draft, inverse, { mutable: true }));
	assert.deepEqual(JSON.parse(JSON.stringify(restored)), doc());
});
