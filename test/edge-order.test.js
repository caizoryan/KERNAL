import { test } from "node:test";
import assert from "node:assert/strict";
import * as Automerge from "@automerge/automerge";
import { applyTransaction } from "./support/frozen-operations.js";
import { keyBetween, orderedEdges, withEdgeOrder, orderEdges } from "../core/edge-order.js";

const edge = (from, order) => ({ from: { node: from, output: "marks" }, to: { node: "f", input: "marks" }, ...(order !== undefined && { order }) });
const ids = (document) => orderedEdges(document.edges).map(([id]) => id);

test("a key falls strictly between its bounds, however often a gap is split", () => {
	let low = null;
	let high = null;
	for (let i = 0; i < 200; i++) {
		const key = keyBetween(low, high);
		if (low !== null) assert.ok(low < key, `${low} < ${key}`);
		if (high !== null) assert.ok(key < high, `${key} < ${high}`);
		assert.ok(!key.endsWith("0"));
		if (i % 2) low = key;
		else high = key;
	}
	let last = null;
	for (let i = 0; i < 200; i++) {
		const key = keyBetween(last, null);
		if (last !== null) assert.ok(last < key);
		last = key;
	}
	assert.throws(() => keyBetween("b", "a"));
	assert.throws(() => keyBetween("a", "a"));
});

test("edges order by key, then id; edges without a key come first, as the Document lists them", () => {
	const edges = { z: edge("z"), b: edge("b", "V"), a: edge("a", "V"), y: edge("y"), c: edge("c", "F") };
	assert.deepEqual(orderedEdges(edges).map(([id]) => id), ["z", "y", "c", "a", "b"]);
});

test("a new edge gets a key after the last edge into its input, several in one transaction in turn", () => {
	const document = { nodes: {}, edges: { a: edge("a", "V"), other: { ...edge("x", "z"), to: { node: "g", input: "marks" } } } };
	const operations = withEdgeOrder(document, [
		{ type: "insert", path: ["edges", "n1"], value: edge("n1") },
		{ type: "insert", path: ["edges", "n2"], value: edge("n2") },
		{ type: "insert", path: ["edges", "kept"], value: edge("kept", "0V") },
	]);
	const after = applyTransaction(document, { operations });
	assert.ok(after.edges.n1.order > "V" && after.edges.n1.order < "z", "keys are scoped to the input");
	assert.ok(after.edges.n2.order > after.edges.n1.order);
	assert.equal(after.edges.kept.order, "0V");
	assert.deepEqual(ids(after).filter((id) => id !== "other"), ["kept", "a", "n1", "n2"]);
});

test("ordering edges changes as few keys as it can: one drag, one key", () => {
	const document = { nodes: {}, edges: { a: edge("a", "F"), b: edge("b", "V"), c: edge("c", "l") } };
	const operations = orderEdges(document, ["c", "a", "b"]);
	assert.equal(operations.length, 1);
	assert.deepEqual(operations[0].path, ["edges", "c", "order"]);
	assert.deepEqual(ids(applyTransaction(document, { operations })), ["c", "a", "b"]);
});

test("ordering edges without keys gives each one", () => {
	const document = { nodes: {}, edges: { a: edge("a"), b: edge("b"), c: edge("c") } };
	const after = applyTransaction(document, { operations: orderEdges(document, ["b", "c", "a"]) });
	assert.deepEqual(ids(after), ["b", "c", "a"]);
	assert.ok(Object.values(after.edges).every((e) => e.order));
});

test("edges with the same key are reordered apart", () => {
	const document = { nodes: {}, edges: { a: edge("a", "V"), b: edge("b", "V") } };
	assert.deepEqual(ids(applyTransaction(document, { operations: orderEdges(document, ["b", "a"]) })), ["b", "a"]);
});

test("edge order survives an Automerge round trip and a merge of two moves", () => {
	let plain = { nodes: {}, edges: { zeta: edge("zeta"), alpha: edge("alpha"), mid: edge("mid") } };
	plain = applyTransaction(plain, { operations: orderEdges(plain, ["zeta", "alpha", "mid"]) });
	const base = Automerge.from(structuredClone(plain));
	const reload = (doc) => Automerge.toJS(Automerge.load(Automerge.save(doc)));
	assert.deepEqual(ids(reload(base)), ["zeta", "alpha", "mid"]);

	// One copy moves mid first, the other moves zeta last; merged, both moves hold.
	const apply = (doc, operations) =>
		Automerge.change(doc, (draft) => {
			for (const { path, value } of operations) draft.edges[path[1]].order = value;
		});
	const plainBase = reload(base);
	const left = apply(Automerge.clone(base), orderEdges(plainBase, ["mid", "zeta", "alpha"]));
	const right = apply(Automerge.clone(base), orderEdges(plainBase, ["alpha", "mid", "zeta"]));
	const merged = reload(Automerge.merge(left, right));
	assert.deepEqual(ids(merged), ["mid", "alpha", "zeta"]);
});
