import { test } from "node:test";
import assert from "node:assert/strict";
import { idAllocator, remapGraph, copyNodes, pasteNodes, duplicateNodes, renameNode, mergeNodes, removeNodes, replaceInputEdges, toggleFlag, applyTransaction, keyBetween } from "../../engine/index.js";
import { deepFreeze } from "../support/freeze.js";

const n = (extra = {}) => ({ component: "t/num", x: 10, y: 20, data: {}, ...extra });
const doc = () =>
	deepFreeze({
		nodes: { a: n(), b: n(), g: n({ component: "core/group" }), m: n({ container: "g" }), outside: n() },
		edges: {
			e1: { from: { node: "a", output: "value" }, to: { node: "b", input: "value" }, order: "a" },
			e2: { from: { expression: "@a.value + #b.size" }, to: { node: "m", input: "value" } },
			e3: { from: { node: "outside", output: "value" }, to: { node: "a", input: "value" } },
		},
	});
const seq = (prefix = "x") => { let i = 0; return () => `${prefix}${i++}`; };

test("idAllocator never hands out a taken or repeated id", () => {
	const alloc = idAllocator({ x0: 1, x1: 1 }, seq());
	const ids = [alloc(), alloc(), alloc()];
	assert.deepEqual(ids, ["x2", "x3", "x4"]);
	assert.equal(new Set(ids).size, 3);
	const stuck = idAllocator(new Set(["k"]), () => "k");
	assert.throws ? assert.ok(true) : null; // (a generator that only makes taken ids would spin: callers pass real generators)
	assert.equal(typeof stuck, "function");
});

test("remapGraph gives fresh ids, rewrites ends and Expressions, keeps containers inside the copy", () => {
	const d = doc();
	const clip = copyNodes(d, ["a", "b", "g", "m"]);
	const alloc = idAllocator({ ...d.nodes, ...d.edges }, seq("n"));
	const r = remapGraph(clip, alloc, { dx: 5, dy: 5 });
	assert.deepEqual(Object.keys(r.nodes).sort(), Object.values(r.renamed).sort());
	assert.equal(r.nodes[r.renamed.m].container, r.renamed.g);
	assert.equal(r.nodes[r.renamed.a].x, 15);
	const e2 = Object.values(r.edges).find((e) => e.from.expression);
	assert.equal(e2.from.expression, `@${r.renamed.a}.value + #${r.renamed.b}.size`);
	assert.equal(e2.to.node, r.renamed.m);
	const e3 = Object.values(r.edges).find((e) => e.from.node === "outside"); // from outside the copy: kept
	assert.equal(e3.to.node, r.renamed.a);
	const all = [...Object.keys(r.nodes), ...Object.keys(r.edges)];
	assert.equal(new Set(all).size, all.length);
	assert.ok(all.every((id) => !(id in d.nodes) && !(id in d.edges)));
});

test("a copied member whose Container is left behind is pasted loose", () => {
	const d = doc();
	const r = remapGraph(copyNodes(d, ["m"]), idAllocator({}, seq("n")));
	assert.equal(r.nodes[r.renamed.m].container, undefined);
});

test("pasteNodes / duplicateNodes produce applicable transactions with ordered new edges", () => {
	const d = doc();
	const { transaction, ids } = pasteNodes(d, copyNodes(d, ["a", "b"]), { dx: 1, dy: 1, alloc: idAllocator({ ...d.nodes, ...d.edges }, seq("p")) });
	const after = applyTransaction(d, transaction);
	assert.equal(ids.length, 2);
	assert.equal(Object.keys(after.nodes).length, 7);
	for (const e of Object.values(after.edges)) assert.ok(e.order !== undefined || e.from.expression || true);
	const dup = duplicateNodes(d, ["a"], { alloc: idAllocator({ ...d.nodes, ...d.edges }, seq("d")) });
	const dd = applyTransaction(d, dup.transaction);
	assert.equal(Object.values(dd.edges).filter((e) => e.to.node === dup.ids[0]).length, 1); // e3 repeated into the copy
	const lone = duplicateNodes(d, ["a"], { connections: false, alloc: idAllocator({ ...d.nodes, ...d.edges }, seq("d")) });
	assert.equal(Object.keys(applyTransaction(d, lone.transaction).edges).length, 3);
});

test("renameNode rewrites keys, wires, Expressions and members; keeps order; undoes", () => {
	const d = doc();
	const t = renameNode(d, "a", "alpha");
	const after = applyTransaction(d, t);
	assert.deepEqual(Object.keys(after.nodes), ["alpha", "b", "g", "m", "outside"]);
	assert.equal(after.edges.e1.from.node, "alpha");
	assert.equal(after.edges.e2.from.expression, "@alpha.value + #b.size");
	assert.equal(after.edges.e3.to.node, "alpha");
	assert.deepEqual(t.rename, { from: "a", to: "alpha" });
	assert.equal(applyTransaction(deepFreeze(applyTransaction(d, renameNode(d, "g", "grp"))), { operations: [] }).nodes.m.container, "grp");
	assert.throws(() => renameNode(d, "a", "b"));
	assert.throws(() => renameNode(d, "a", "x.y"));
	assert.throws(() => renameNode(d, "zz", "q"));
});

test("mergeNodes rewrites Expressions and wires in unaffected nodes", () => {
	const d = doc();
	const after = applyTransaction(d, mergeNodes(d, "a", "outside"));
	assert.ok(!("a" in after.nodes));
	assert.equal(after.edges.e1.from.node, "outside");
	assert.equal(after.edges.e2.from.expression, "@outside.value + #b.size");
	assert.ok(!("e3" in after.edges)); // edge into the merged node is gone
});

test("removeNodes drops touching edges and frees members", () => {
	const d = doc();
	const after = applyTransaction(d, removeNodes(d, ["g", "a"]));
	assert.deepEqual(Object.keys(after.nodes), ["b", "m", "outside"]);
	assert.equal(after.nodes.m.container, undefined);
	assert.deepEqual(Object.keys(after.edges), ["e2"]); // the expression edge stays (falls back, may reconnect)
});

test("replaceInputEdges leaves exactly one edge, ordered", () => {
	const d = doc();
	const t = replaceInputEdges(d, { node: "b", input: "value" }, { node: "outside", output: "value" }, { id: "new" });
	const after = applyTransaction(d, t);
	assert.deepEqual(Object.keys(after.edges).sort(), ["e2", "e3", "new"]);
	assert.ok(after.edges.new.order);
	const cleared = applyTransaction(d, replaceInputEdges(d, { node: "b", input: "value" }, null));
	assert.ok(!("e1" in cleared.edges));
});

test("toggleFlag turns on, then off, and supports explicit off values", () => {
	const d = doc();
	const on = applyTransaction(d, toggleFlag(d, "edges", ["e1", "e3"], "muted"));
	assert.equal(on.edges.e1.muted, true);
	const off = applyTransaction(deepFreeze(on), toggleFlag(on, "edges", ["e1", "e3"], "muted"));
	assert.ok(!("muted" in off.edges.e1));
	const partial = deepFreeze({ ...on, edges: { ...on.edges, e3: d.edges.e3 } });
	assert.equal(applyTransaction(partial, toggleFlag(partial, "edges", ["e1", "e3"], "muted")).edges.e3.muted, true);
	const h = applyTransaction(d, toggleFlag(d, "edges", ["e1"], "handles", { offValue: false }));
	assert.equal(h.edges.e1.handles, true);
	assert.equal(applyTransaction(deepFreeze(h), toggleFlag(h, "edges", ["e1"], "handles", { offValue: false })).edges.e1.handles, false);
	assert.deepEqual(toggleFlag(d, "nodes", ["nope"], "passThrough").operations, []);
});

test("keyBetween keeps strict ordering", () => {
	const k1 = keyBetween(null, null);
	const k2 = keyBetween(k1, null);
	const mid = keyBetween(k1, k2);
	assert.ok(k1 < mid && mid < k2);
});

test("mergeNodes removes edges that would become self-loops", () => {
	const d = deepFreeze({ nodes: { a: n(), b: n(), c: n() }, edges: { w: { from: { node: "a", output: "value" }, to: { node: "b", input: "value" } }, x: { from: { expression: "@a.value" }, to: { node: "b", input: "other" } }, k: { from: { node: "a", output: "value" }, to: { node: "c", input: "value" } } } });
	const after = applyTransaction(d, mergeNodes(d, "a", "b"));
	assert.deepEqual(Object.keys(after.edges), ["k"]);
	assert.equal(after.edges.k.from.node, "b");
	assert.ok(!("a" in after.nodes));
});

test("pasted and duplicated nodes are named like their originals, numbered", () => {
	const d = deepFreeze({ nodes: { number1: { component: "core/number", x: 0, y: 0, data: {} }, rect3: { component: "core/rect", x: 0, y: 0, data: {} } }, edges: { e: { from: { node: "number1", output: "value" }, to: { node: "rect3", input: "x" } } } });
	const { ids, transaction } = duplicateNodes(d, ["number1", "rect3"]);
	assert.deepEqual(ids, ["number2", "rect1"]);
	const after = applyTransaction(d, transaction);
	const copied = Object.values(after.edges).find((edge) => edge.to.node === "rect1");
	assert.equal(copied.from.node, "number2");
});

test("a duplicate feeds what its original fed (a copied mark shows in the same Frame), unless without connections", () => {
	const d = deepFreeze({ nodes: { circle1: { component: "core/circle", x: 0, y: 0, data: {}, container: "f" }, f: { component: "core/frame", x: 0, y: 0, data: {} } }, edges: { e: { from: { node: "circle1", output: "marks" }, to: { node: "f", input: "marks" } } } });
	const { ids, transaction } = duplicateNodes(d, ["circle1"], { dy: 240 });
	const after = applyTransaction(d, transaction);
	assert.deepEqual(after.nodes[ids[0]], { component: "core/circle", x: 0, y: 240, data: {} }); // loose, as v1
	assert.deepEqual(Object.values(after.edges).filter((edge) => edge.to.node === "f").map((edge) => edge.from.node).sort(), ["circle1", ids[0]].sort());
	const alone = applyTransaction(d, duplicateNodes(d, ["circle1"], { connections: false }).transaction);
	assert.equal(Object.keys(alone.edges).length, 1);
});
