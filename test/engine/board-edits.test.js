import { test } from "node:test";
import assert from "node:assert/strict";
import { addNodeOnEdges, swapNodes, mergeInto, connectMatching, passThroughNodes, replaceNodes, resizeNode, applyTransaction, idAllocator } from "../../engine/index.js";
import { deepFreeze } from "../support/freeze.js";

const components = {
	"t/num": { inputs: { value: { kind: "number" } }, outputs: { value: { kind: "number" } } },
	"t/clamp": { inputs: { value: { kind: "number" }, min: { kind: "number" } }, outputs: { value: { kind: "number" } } },
	"t/rect": { inputs: { x: { kind: "number" }, width: { kind: "number" } }, outputs: { marks: { kind: "marks" } } },
	"t/circle": { inputs: { x: { kind: "number" }, radius: { kind: "number" } }, outputs: { marks: { kind: "marks" } } },
	"t/frame": { inputs: { marks: { kind: "marks", collect: true } }, outputs: {} },
};
const node = (component, x = 0, y = 0) => ({ component, x, y, data: {} });
const w = (from, output, to, input) => ({ from: { node: from, output }, to: { node: to, input } });
const seq = () => {
	let n = 0;
	return () => `${++n}`;
};
const alloc = (document) => idAllocator({ ...document.edges }, seq());

test("addNodeOnEdges splices one node into the wires it fits, sharing it unless `each`", () => {
	const d = deepFreeze({ nodes: { n: node("t/num", 0, 0), r: node("t/rect", 200, 100), c: node("t/circle", 200, 300) }, edges: { e1: w("n", "value", "r", "x"), e2: w("n", "value", "c", "x") } });
	const { transaction, ids } = addNodeOnEdges(d, components, ["e1", "e2"], { component: "t/clamp", name: (i) => `clamp${i + 1}`, alloc: alloc(d) });
	assert.deepEqual(ids, ["clamp1"]);
	const after = applyTransaction(d, transaction);
	assert.deepEqual(after.nodes.clamp1, { component: "t/clamp", x: 100, y: 50, data: {} }); // between the first wire's ends
	const edges = Object.values(after.edges).map((e) => `${e.from.node}.${e.from.output}>${e.to.node}.${e.to.input}`).sort();
	// the second wire would need `value` again, which doesn't collect, so it stays as it was
	assert.deepEqual(edges, ["clamp1.value>r.x", "n.value>c.x", "n.value>clamp1.value"]);
	const each = addNodeOnEdges(d, components, ["e1", "e2"], { component: "t/clamp", name: (i) => `clamp${i + 1}`, each: true, alloc: alloc(d) });
	assert.deepEqual(each.ids, ["clamp1", "clamp2"]);
	assert.equal(addNodeOnEdges(d, components, ["e1"], { component: "t/frame", name: () => "f" }), null); // no number port
});

test("swapNodes trades places and moves the wires that fit the other node; null when none fits", () => {
	const d = deepFreeze({ nodes: { n: node("t/num"), r: node("t/rect", 10, 20), c: node("t/circle", 50, 60), f: node("t/frame") }, edges: { a: w("n", "value", "r", "width"), b: w("r", "marks", "f", "marks"), x: w("n", "value", "r", "x") } });
	const after = applyTransaction(d, swapNodes(d, components, ["r", "c"]));
	assert.deepEqual([after.nodes.r.x, after.nodes.c.x], [50, 10]);
	assert.equal(after.edges.a.to.node, "r"); // circle has no width: stays
	assert.equal(after.edges.b.from.node, "c");
	assert.equal(after.edges.x.to.node, "c");
	assert.equal(swapNodes(d, components, ["n", "f"]), null);
});

test("mergeInto moves a node's wires onto its twin and deletes it; null across components or onto a taken input", () => {
	const d = deepFreeze({ nodes: { a: node("t/rect"), b: node("t/rect"), n: node("t/num"), m: node("t/num"), f: node("t/frame"), k: { ...node("t/num"), container: "a" } }, edges: { e1: w("a", "marks", "f", "marks"), e2: w("n", "value", "a", "x"), e3: w("b", "marks", "f", "marks") } });
	const after = applyTransaction(d, mergeInto(d, components, ["a", "b"]));
	assert.equal(after.nodes.a, undefined);
	assert.equal(after.edges.e1, undefined); // b feeds f already
	assert.deepEqual(after.edges.e2.to, { node: "b", input: "x" });
	assert.equal(after.nodes.k.container, "b");
	assert.equal(mergeInto(d, components, ["a", "n"]), null);
	const taken = deepFreeze({ ...d, edges: { ...d.edges, e4: w("m", "value", "b", "x") } });
	assert.equal(mergeInto(taken, components, ["a", "b"]), null);
});

test("connectMatching wires same-named ports of matching kinds, skipping taken inputs", () => {
	const d = deepFreeze({ nodes: { a: node("t/clamp"), b: node("t/clamp"), r: node("t/rect") }, edges: {} });
	const after = applyTransaction(d, connectMatching(d, components, ["a", "b"], { alloc: alloc(d) }));
	assert.deepEqual(Object.values(after.edges).map((e) => e.to.input), ["value"]);
	assert.equal(connectMatching(after, components, ["a", "b"]), null);
	assert.equal(connectMatching(d, components, ["a", "r"]), null);
});

test("passThroughNodes toggles, and resizeNode sets layout bounds", () => {
	const d = deepFreeze({ nodes: { a: node("t/num"), b: { ...node("t/num"), passThrough: true } }, edges: {} });
	const on = applyTransaction(d, passThroughNodes(d, ["a", "b"]));
	assert.ok(on.nodes.a.passThrough && on.nodes.b.passThrough);
	assert.equal(applyTransaction(on, passThroughNodes(on, ["a", "b"])).nodes.a.passThrough, undefined);
	assert.deepEqual(applyTransaction(d, resizeNode(d, "a", { width: 300, height: 200 })).nodes.a, { ...d.nodes.a, width: 300, height: 200 });
	assert.throws(() => resizeNode(d, "a", { width: 0 }), /invalid/);
});

test("replaceNodes replaces selected nodes while keeping compatible data fields and wires", () => {
	const comps = {
		...components,
		"t/rect": { schema: { x: { kind: "number" }, width: { kind: "number" } }, inputs: { x: { kind: "number" }, width: { kind: "number" } }, outputs: { marks: { kind: "marks" } } },
		"t/circle": { schema: { x: { kind: "number" }, radius: { kind: "number" } }, inputs: { x: { kind: "number" }, radius: { kind: "number" } }, outputs: { marks: { kind: "marks" } } },
	};
	const d = deepFreeze({
		nodes: { n: node("t/num"), r: { component: "t/rect", x: 10, y: 20, data: { x: 42, width: 99 } }, f: node("t/frame") },
		edges: { e1: w("n", "value", "r", "x"), e2: w("n", "value", "r", "width"), e3: w("r", "marks", "f", "marks") },
	});
	const { transaction, ids } = replaceNodes(d, comps, ["r"], { component: "t/circle", alloc: alloc(d) });
	assert.deepEqual(ids, ["circle1"]);
	const after = applyTransaction(d, transaction);
	assert.equal(after.nodes.r, undefined);
	assert.deepEqual(after.nodes.circle1.data, { x: 42 });
	const wires = Object.values(after.edges).map((e) => `${e.from.node}.${e.from.output}>${e.to.node}.${e.to.input}`).sort();
	assert.deepEqual(wires, ["circle1.marks>f.marks", "n.value>circle1.x"]);
});
