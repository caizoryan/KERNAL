import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../engine/index.js";
import { deepFreeze } from "../support/freeze.js";

const comps = { "core/group": { container: "marks" }, "t/leaf": {} };
const n = (component = "t/leaf", extra = {}) => ({ component, x: 0, y: 0, data: {}, ...extra });
const doc = (nodes, edges = {}) => deepFreeze({ nodes, edges });

test("containerIndex: membership, descendants, only real Containers count", () => {
	const d = doc({ g: n("core/group"), h: n("core/group", { container: "g" }), a: n("t/leaf", { container: "h" }), b: n("t/leaf", { container: "a" }), c: n("t/leaf", { container: "ghost" }) });
	const idx = E.containerIndex(d, comps);
	assert.equal(idx.containerOf("a"), "h");
	assert.equal(idx.containerOf("b"), null); // a leaf is not a Container
	assert.equal(idx.containerOf("c"), null);
	assert.deepEqual(idx.descendantsOf("g"), ["h", "a"]);
	assert.deepEqual(idx.membersOf("g"), ["h"]);
	assert.ok(idx.isContainer("g") && !idx.isContainer("a"));
});

test("a membership loop (from merged Documents) is broken deterministically", () => {
	const d = doc({ p: n("core/group", { container: "q" }), q: n("core/group", { container: "p" }) });
	const idx = E.containerIndex(d, comps);
	assert.equal(idx.containerOf("p"), null); // smallest id is shown loose
	assert.equal(idx.containerOf("q"), "p");
});

test("isStub is derived from membership and the drop input", () => {
	const d = doc({ g: n("core/group"), m: n("t/leaf", { container: "g" }), o: n() });
	const stub = { from: { node: "m", output: "marks" }, to: { node: "g", input: "marks" } };
	assert.equal(E.isStub(d, comps, stub), true);
	assert.equal(E.isStub(d, comps, { ...stub, from: { node: "o", output: "marks" } }), false);
	assert.equal(E.isStub(d, comps, { from: { expression: "@m.x" }, to: stub.to }), false);
});

test("addToContainer / removeFromContainer / groupNodes", () => {
	const d = doc({ g: n("core/group"), a: n(), b: n("t/leaf", { container: "g" }) });
	const added = E.applyTransaction(d, E.addToContainer(d, comps, ["a", "b"], "g"));
	assert.equal(added.nodes.a.container, "g");
	assert.throws(() => E.addToContainer(d, comps, ["a"], "b"), /not a Container/);
	assert.throws(() => E.addToContainer(d, comps, ["g"], "g"), /loop/);
	const h = doc({ g: n("core/group"), h: n("core/group", { container: "g" }) });
	assert.throws(() => E.addToContainer(h, comps, ["g"], "h"), /loop/);
	const out = E.applyTransaction(d, E.removeFromContainer(d, ["a", "b"]));
	assert.equal(out.nodes.b.container, undefined);
	const grouped = E.applyTransaction(d, E.groupNodes(d, comps, ["a", "b"], { id: "grp", x: 5, y: 6 }));
	assert.equal(grouped.nodes.a.container, "grp");
	assert.equal(grouped.nodes.grp.container, undefined); // a and b sat in different Containers
	const same = doc({ g: n("core/group"), a: n("t/leaf", { container: "g" }), b: n("t/leaf", { container: "g" }) });
	assert.equal(E.applyTransaction(same, E.groupNodes(same, comps, ["a", "b"], { id: "grp" })).nodes.grp.container, "g");
	assert.throws(() => E.groupNodes(d, comps, ["a"], { id: "g" }), /taken/);
});

test("View state: defaults and transitions", () => {
	const v = E.viewWithDefaults();
	assert.equal(v.mode, "graph");
	assert.deepEqual(v.filters, { wires: "all", ports: true, framesOnly: false, bareFrames: false, focus: "all" });
	assert.equal(v.pinned, undefined);
	const tune = E.modeView(v, "tune");
	assert.equal(tune.mode, "tune");
	assert.equal(tune.panels.inspector, true);
	assert.equal(E.modeView(tune, "graph").panels.inspector, true);
	assert.throws(() => E.modeView(v, "view"));
});

test("View filters are independent toggles", () => {
	let v = E.viewWithDefaults();
	v = E.toggleFilter(v, "ports");
	v = E.filterView(v, { wires: "dim" });
	v = E.toggleFilter(v, "framesOnly");
	assert.deepEqual(v.filters, { wires: "dim", ports: false, framesOnly: true, bareFrames: false, focus: "all" });
	assert.throws(() => E.filterView(v, { wires: "bold" }));
	assert.throws(() => E.filterView(v, { focus: "x" }));
	assert.throws(() => E.toggleFilter(v, "wires"));
	assert.equal(E.filterView(v, { focus: "linked" }).filters.wires, "dim");
});

test("View selection, spotlight, zoom, history, pruning and rename", () => {
	let v = E.viewWithDefaults();
	v = E.selectView(v, { nodes: ["a"] });
	v = E.pickView(v, { nodes: ["b"] }, { add: true });
	assert.deepEqual(v.selection.nodes, ["a", "b"]);
	v = E.pickView(v, { nodes: ["a"] }, { toggle: true });
	assert.deepEqual(v.selection.nodes, ["b"]);
	assert.deepEqual(E.pickView(v, { nodes: [] }, { add: true }).selection.nodes, ["b"]);
	v = E.toggleSpotlightView(v, "b");
	assert.equal(v.spotlight, "b");
	assert.equal(E.toggleSpotlightView(v, "b").spotlight, null);
	const z = E.zoomView(v, { x: 100, y: 100 }, 2);
	assert.equal(z.zoom, 2);
	assert.deepEqual(z.pan, { x: -100, y: -100 });
	assert.equal(E.zoomView(v, { x: 0, y: 0 }, 99).zoom, 4);
	assert.equal(E.historyView(v, 7).historyPosition, 7);
	v = E.nodeView(v, "b", { fold: 2 });
	const renamed = E.renameInView(v, "b", "bee");
	assert.deepEqual(renamed.selection.nodes, ["bee"]);
	assert.equal(renamed.spotlight, "bee");
	assert.deepEqual(renamed.nodes, { bee: { fold: 2 } });
	const pruned = E.pruneView(v, { nodes: {}, edges: {} });
	assert.deepEqual(pruned.selection.nodes, []);
	assert.equal(pruned.spotlight, null);
	assert.equal(E.pruneView(E.viewWithDefaults(), { nodes: {}, edges: {} }).selection.nodes.length, 0);
});

test("dropIntoContainer adds a Stub per node, moving a member re-wires it, pullOutOfContainer takes the Stub too", () => {
	const kinds = { "core/group": { container: "marks", schema: { marks: { kind: "marks", collect: true } } }, "t/leaf": { outputs: { marks: { kind: "marks" } } }, "t/data": { outputs: { value: { kind: "number" } } } };
	const d = doc({ g: n("core/group"), h: n("core/group"), a: n(), v: n("t/data") });
	const dropped = E.applyOperations(d, E.dropIntoContainer(d, kinds, ["a", "v"], "g", { alloc: E.idAllocator({}, () => "x") }).operations).document;
	assert.equal(dropped.nodes.a.container, "g");
	assert.equal(dropped.nodes.v.container, "g");
	assert.deepEqual(Object.values(dropped.edges).map((e) => [e.from, e.to.node, e.to.input]), [[{ node: "a", output: "marks" }, "g", "marks"]]); // data has no marks output: a member without a Stub
	assert.ok(Object.values(dropped.edges)[0].order);

	const moved = E.applyOperations(dropped, E.dropIntoContainer(dropped, kinds, ["a"], "h").operations).document;
	assert.deepEqual(Object.values(moved.edges).map((e) => e.to.node), ["h"]);
	const out = E.applyOperations(moved, E.pullOutOfContainer(moved, kinds, ["a"]).operations).document;
	assert.equal(out.nodes.a.container, undefined);
	assert.deepEqual(out.edges, {});
});

test("groupNodes: members are wired into the group, and a Frame they all fed is fed by the group in their place", () => {
	const marks = { inputs: { marks: { kind: "marks", collect: true } }, outputs: { marks: { kind: "marks" } } };
	const specs = { "core/group": { container: "marks", ...marks }, "core/frame": { container: "marks", ...marks }, "t/shape": { outputs: { marks: { kind: "marks" } } } };
	const wire = (from, order) => ({ from: { node: from, output: "marks" }, to: { node: "f", input: "marks" }, order });
	const d = doc({ f: n("core/frame"), a: n("t/shape"), b: n("t/shape"), c: n("t/shape") }, { e1: wire("b", "a"), e2: wire("a", "b"), e3: wire("c", "c") });
	const ids = ["g-edge"].concat(["s1", "s2"]);
	const alloc = () => ids.shift();
	const grouped = E.applyTransaction(d, E.groupNodes(d, specs, ["a", "b"], { id: "grp", alloc }));
	assert.equal(grouped.nodes.a.container, "grp");
	assert.deepEqual(Object.keys(grouped.edges).sort(), ["e3", "g-edge", "s1", "s2"]);
	assert.deepEqual(grouped.edges["g-edge"], { from: { node: "grp", output: "marks" }, to: { node: "f", input: "marks" }, order: "a" }); // b's place
	// the members keep the order they stacked in the Frame: b, then a
	const into = E.orderedEdges(grouped.edges).filter(([, edge]) => edge.to.node === "grp").map(([, edge]) => edge.from.node);
	assert.deepEqual(into, ["b", "a"]);
});
