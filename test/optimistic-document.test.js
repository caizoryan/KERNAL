import { test } from "node:test";
import assert from "node:assert/strict";
import { createOptimisticDocument } from "../core/optimistic-document.js";
import { applyTransaction } from "./support/frozen-operations.js";
import { deepFreeze } from "./support/freeze.js";

const sketch = () =>
	deepFreeze({
		nodes: { a: { component: "number", x: 0, y: 0, data: {} }, b: { component: "number", x: 5, y: 0, data: {} } },
		edges: {},
		ties: {},
		clusters: {},
		variables: {},
		functions: {},
	});
const set = (path, value) => ({ type: "set", path, value });
const tx = (id, ...operations) => ({ id, name: id, author: "me", operations });
const entry = (transaction, position = 1) => ({ ...transaction, position });

function counted() {
	const calls = { n: 0 };
	const model = createOptimisticDocument({
		apply: (document, transaction) => {
			calls.n++;
			return applyTransaction(document, transaction);
		},
	});
	return { model, calls };
}

test("a confirmed Document is shown as is", () => {
	const { model } = counted();
	const doc = sketch();
	model.confirm(doc);
	assert.equal(model.shown(), doc);
});

test("a pending Transaction shows at once on top of the confirmed Document", () => {
	const { model } = counted();
	model.confirm(sketch());
	model.add(tx("t1", set(["nodes", "a", "x"], 10)));
	assert.equal(model.shown().nodes.a.x, 10);
});

test("a preview is one apply on the cached base, however many are pending", () => {
	const { model, calls } = counted();
	model.confirm(sketch());
	for (let i = 0; i < 5; i++) model.add(tx(`t${i}`, set(["nodes", "a", "x"], i)));
	calls.n = 0;
	model.preview([set(["nodes", "b", "x"], 99)]);
	assert.equal(calls.n, 1);
	assert.equal(model.shown().nodes.b.x, 99);
	assert.equal(model.shown().nodes.a.x, 4);
	model.preview([set(["nodes", "b", "x"], 100)]);
	assert.equal(calls.n, 2);
});

test("preview(null) ends the preview and restores the base identity", () => {
	const { model } = counted();
	model.confirm(sketch());
	const base = model.add(tx("t1", set(["nodes", "a", "x"], 1)));
	model.preview([set(["nodes", "b", "x"], 99)]);
	assert.notEqual(model.shown(), base);
	model.preview(null);
	assert.equal(model.shown(), base);
});

test("adding a Transaction ends the preview", () => {
	const { model } = counted();
	model.confirm(sketch());
	model.preview([set(["nodes", "b", "x"], 99)]);
	model.add(tx("t1", set(["nodes", "a", "x"], 1)));
	assert.equal(model.shown().nodes.b.x, 5);
});

test("a preview that does not apply is ignored without throwing", () => {
	const { model } = counted();
	const doc = sketch();
	model.confirm(doc);
	model.preview([{ type: "set", path: ["nodes", "nope", "deep", "x"], value: 1 }]);
	assert.equal(model.shown(), doc);
});

test("the echo of the oldest pending Transaction keeps the shown Document's identity, with no further apply", () => {
	const { model, calls } = counted();
	model.confirm(sketch());
	const t1 = tx("t1", set(["nodes", "a", "x"], 10));
	const before = model.add(t1);
	calls.n = 0;
	const { own } = model.receive(entry(t1));
	assert.equal(own, true);
	assert.equal(calls.n, 0);
	assert.equal(model.shown(), before);
});

test("echoes in order keep identity for each, and the last pending still shows", () => {
	const { model } = counted();
	model.confirm(sketch());
	const t1 = tx("t1", set(["nodes", "a", "x"], 1));
	const t2 = tx("t2", set(["nodes", "a", "x"], 2));
	model.add(t1);
	const before = model.add(t2);
	model.receive(entry(t1, 1));
	assert.equal(model.shown(), before);
	model.receive(entry(t2, 2));
	assert.equal(model.shown(), before);
	assert.equal(model.shown().nodes.a.x, 2);
});

test("an echo during a preview leaves the preview showing", () => {
	const { model } = counted();
	model.confirm(sketch());
	const t1 = tx("t1", set(["nodes", "a", "x"], 10));
	model.add(t1);
	model.preview([set(["nodes", "b", "x"], 77)]);
	model.receive(entry(t1));
	assert.equal(model.shown().nodes.a.x, 10);
	assert.equal(model.shown().nodes.b.x, 77);
});

test("another author's Transaction rebases pending ones on top", () => {
	const { model } = counted();
	model.confirm(sketch());
	model.add(tx("mine", set(["nodes", "a", "x"], 10)));
	const { own } = model.receive(entry({ id: "theirs", author: "you", operations: [set(["nodes", "b", "x"], 50)] }));
	assert.equal(own, false);
	assert.equal(model.shown().nodes.a.x, 10);
	assert.equal(model.shown().nodes.b.x, 50);
});

test("the server's order wins when both write the same field", () => {
	const { model } = counted();
	model.confirm(sketch());
	model.add(tx("mine", set(["nodes", "a", "x"], 10)));
	model.receive(entry({ id: "theirs", operations: [set(["nodes", "a", "x"], 50)] }, 1));
	assert.equal(model.shown().nodes.a.x, 10); // mine is still pending, so it sits on top
	model.receive(entry(tx("mine", set(["nodes", "a", "x"], 10)), 2));
	assert.equal(model.shown().nodes.a.x, 10);
});

test("a pending Transaction that no longer applies after a rebase is dropped from view without throwing", () => {
	const { model } = counted();
	model.confirm(sketch());
	model.add(tx("mine", set(["nodes", "b", "data", "label"], "hi")));
	model.add(tx("later", set(["nodes", "a", "x"], 3)));
	model.receive(entry({ id: "theirs", operations: [{ type: "remove", path: ["nodes", "b"] }] }));
	assert.equal(model.shown().nodes.b, undefined);
	assert.equal(model.shown().nodes.a.x, 3);
});

test("a rejection removes the pending Transaction and returns it", () => {
	const { model } = counted();
	model.confirm(sketch());
	const kept = model.add(tx("t1", set(["nodes", "a", "x"], 1)));
	const bad = tx("t2", set(["nodes", "b", "x"], 2));
	bad.rename = { from: "a", to: "z" };
	model.add(bad);
	const refused = model.reject("t2");
	assert.equal(refused.rename.to, "z");
	assert.equal(model.shown().nodes.b.x, 5);
	assert.equal(model.shown().nodes.a.x, 1);
	assert.equal(model.shown(), kept);
	assert.equal(model.reject("t2"), undefined);
});

test("an echo of a Transaction that never applied here still confirms it", () => {
	const { model } = counted();
	model.confirm(sketch());
	const odd = tx("odd", set(["nodes", "b", "x"], 1));
	model.add(tx("first", set(["nodes", "a", "x"], 1)));
	model.receive(entry({ id: "theirs", operations: [{ type: "remove", path: ["nodes", "b"] }] }, 1));
	model.add(odd); // does not apply: b is gone
	assert.equal(model.shown().nodes.b, undefined);
	model.receive(entry(tx("first", set(["nodes", "a", "x"], 1)), 2));
	assert.equal(model.shown().nodes.a.x, 1);
});

test("a new confirmed Document drops pending but not the gesture in progress", () => {
	const { model } = counted();
	model.confirm(sketch());
	model.add(tx("t1", set(["nodes", "a", "x"], 1)));
	model.preview([set(["nodes", "b", "x"], 9)]);
	const fresh = sketch();
	model.confirm(fresh);
	assert.equal(model.shown().nodes.a.x, 0);
	assert.equal(model.shown().nodes.b.x, 9);
	model.preview(null);
	assert.equal(model.shown(), fresh);
});
