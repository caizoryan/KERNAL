import { test } from "node:test";
import assert from "node:assert/strict";
import { applyTransaction, applyWithInverse } from "./support/frozen-operations.js";
import { removeNodes, copyNodes, pasteNodes, duplicateNodes, moveNodes, groupNodes, addNodeIntoFrame, markComponents } from "../core/edits.js";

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
		[{ from: { node: "new1", output: "value" }, to: { node: "new2", input: "radius" }, order: "V" }],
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

test("a node added on connections splices those it can take, one node for all or one each", async () => {
	const { addNodeOnEdges } = await import("../core/edits.js");
	const { applyTransaction } = await import("./support/frozen-operations.js");
	const rect = await import("../components/rect/rect.js");
	const circle = await import("../components/circle/circle.js");
	const frame = await import("../components/frame/frame.js");
	const group = await import("../components/group.js");
	const components = { rect, circle, frame, group };
	const document = {
		nodes: {
			r: { component: "rect", x: 0, y: 0, data: {} },
			c: { component: "circle", x: 100, y: 0, data: {} },
			f: { component: "frame", x: 100, y: 100, data: {} },
		},
		edges: {
			rm: { from: { node: "r", output: "marks" }, to: { node: "f", input: "marks" } },
			rh: { from: { node: "r", output: "handle" }, to: { node: "f", input: "handle" } },
			cm: { from: { node: "c", output: "marks" }, to: { node: "f", input: "marks" } },
		},
	};
	let n = 0;
	const newId = () => `n${n++}`;
	const links = (doc) => Object.values(doc.edges).map((e) => `${e.from.node}.${e.from.output}>${e.to.node}.${e.to.input}`).sort();

	const all = addNodeOnEdges(document, components, ["rm", "rh", "cm"], { component: "group", newId });
	assert.equal(all.ids.length, 1);
	const [g] = all.ids;
	assert.deepEqual(links(applyTransaction(document, all.transaction)), [`${g}.marks>f.marks`, `c.marks>${g}.marks`, "r.handle>f.handle", `r.marks>${g}.marks`].sort(), "an old Handle edge has no port on a group to splice through; the rect's Handle travels with its marks (ADR 0028)");

	const each = addNodeOnEdges(document, components, ["rm", "cm"], { component: "group", newId, each: true });
	assert.equal(each.ids.length, 2);
	assert.equal(links(applyTransaction(document, each.transaction)).filter((l) => l.endsWith(">f.marks")).length, 2);

	assert.equal(addNodeOnEdges(document, components, ["rh"], { component: "group", newId }), null, "nothing takes a Handle edge any more");
});

test("replacing a node keeps its place, cluster, shared data and compatible connections", async () => {
	const { replaceNodes } = await import("../core/edits.js");
	const { applyTransaction } = await import("./support/frozen-operations.js");
	const rect = await import("../components/rect/rect.js");
	const circle = await import("../components/circle/circle.js");
	const frame = await import("../components/frame/frame.js");
	const number = await import("../components/number/number.js");
	const components = { rect, circle, frame, number };
	const document = {
		nodes: {
			n: { component: "number", x: 0, y: 0, data: { value: 5 } },
			r: { component: "rect", x: 10, y: 20, data: { fill: "red", width: 30 } },
			f: { component: "frame", x: 100, y: 0, data: {} },
		},
		edges: {
			a: { from: { node: "n", output: "value" }, to: { node: "r", input: "width" } },
			b: { from: { node: "r", output: "marks" }, to: { node: "f", input: "marks" } },
			c: { from: { node: "r", output: "handle" }, to: { node: "f", input: "handle" } },
		},
		clusters: { g: { label: "G", nodes: ["r", "f"] } },
	};
	let n = 0;
	const result = replaceNodes(document, components, ["r"], { component: "circle", newId: () => `n${n++}` });
	const after = applyTransaction(document, result.transaction);
	const [id] = result.ids;
	assert.equal(after.nodes.r, undefined);
	assert.deepEqual([after.nodes[id].component, after.nodes[id].x, after.nodes[id].y, after.nodes[id].data], ["circle", 10, 20, { fill: "red" }]);
	assert.deepEqual(after.clusters.g.nodes, [id, "f"]);
	const links = Object.values(after.edges).map((e) => `${e.from.node}.${e.from.output}>${e.to.node}.${e.to.input}`).sort();
	assert.deepEqual(links, [`${id}.marks>f.marks`], "the width connection has no port on a circle, nor does an old Handle edge (ADR 0028); marks carry over");
});

test("swapping two nodes trades their places and moves each connection to the same port on the other", async () => {
	const { swapConnections } = await import("../core/edits.js");
	const rect = await import("../components/rect/rect.js");
	const circle = await import("../components/circle/circle.js");
	const frame = await import("../components/frame/frame.js");
	const number = await import("../components/number/number.js");
	const components = { rect, circle, frame, number };
	const links = (document) => Object.entries(document.edges).map(([id, e]) => `${id}:${e.from.node}.${e.from.output}>${e.to.node}.${e.to.input}`).sort();
	const document = {
		nodes: {
			n: { component: "number", x: 0, y: 0, data: { key: "size" } },
			r: { component: "rect", x: 10, y: 20, data: {} },
			c: { component: "circle", x: 300, y: 400, data: {} },
			f: { component: "frame", x: 0, y: 0, data: {} },
		},
		edges: {
			a: { from: { node: "n", output: "size" }, to: { node: "r", input: "x" } },
			b: { from: { node: "r", output: "marks" }, to: { node: "f", input: "marks" } },
			c: { from: { node: "c", output: "marks" }, to: { node: "f", input: "marks" } },
		},
	};
	const swapped = applyTransaction(document, swapConnections(document, components, ["r", "c"]));
	assert.deepEqual(links(swapped), ["a:n.size>c.x", "b:c.marks>f.marks", "c:r.marks>f.marks"], "same edge ids, so the Frame's order of marks is kept");

	assert.deepEqual([swapped.nodes.r.x, swapped.nodes.r.y, swapped.nodes.c.x, swapped.nodes.c.y], [300, 400, 10, 20], "and they trade places");

	// A connection that does not fit the other node stays where it is; the rest still swap.
	const unfit = { ...document, edges: { ...document.edges, w: { from: { node: "n", output: "size" }, to: { node: "r", input: "width" } } } };
	const partly = applyTransaction(unfit, swapConnections(unfit, components, ["r", "c"]));
	assert.deepEqual(links(partly), ["a:n.size>c.x", "b:c.marks>f.marks", "c:r.marks>f.marks", "w:n.size>r.width"], "a circle has no width input, so that one stays on the rect");
	assert.equal(partly.nodes.c.x, 10);

	// When nothing fits, nothing moves: not a connection, not a place.
	assert.equal(swapConnections(document, components, ["n", "f"]), null, "a frame has no size output, a number no marks input");
	const onlyUnfit = { ...document, edges: { w: unfit.edges.w } };
	assert.equal(swapConnections(onlyUnfit, components, ["r", "c"]), null);
});

test("swapping turns a connection between the two around, and finds outputs only evaluation names", async () => {
	const { swapConnections } = await import("../core/edits.js");
	const number = await import("../components/number/number.js");
	const document = {
		nodes: { p: { component: "number", x: 0, y: 0, data: { key: "width" } }, q: { component: "number", x: 0, y: 0, data: { key: "width" } } },
		edges: { e: { from: { node: "p", output: "width" }, to: { node: "q", input: "value" } } },
	};
	assert.equal(swapConnections(document, { number }, ["p", "q"]), null, "without results q's width output is unknown");
	const results = { p: { outputs: { width: 1 } }, q: { outputs: { width: 1 } } };
	const after = applyTransaction(document, swapConnections(document, { number }, ["p", "q"], results));
	assert.deepEqual(after.edges.e, { from: { node: "q", output: "width" }, to: { node: "p", input: "value" } });
});

test("muting connections keeps them, flagged, and muting them again unmutes them, each one transaction", async () => {
	const { muteEdges } = await import("../core/edits.js");
	const muted = applyTransaction(sketch(), muteEdges(sketch(), ["ab"]));
	assert.deepEqual(muted.edges.ab, { ...sketch().edges.ab, muted: true });
	assert.deepEqual(muted.edges.bc, sketch().edges.bc);
	const mixed = muteEdges(muted, ["ab", "bc"]);
	assert.equal(mixed.name, "mute connections", "not all muted, so it mutes the rest");
	const both = applyTransaction(muted, mixed);
	const unmuted = applyTransaction(both, muteEdges(both, ["ab", "bc"]));
	assert.deepEqual(unmuted.edges, sketch().edges);
});

test("a connection always names both ports, taking the output's name on an open (ANY) input", async () => {
	const { connect } = await import("../core/edits.js");
	const document = sketch();
	assert.deepEqual(connect(document, { id: "n", from: { node: "a" }, to: { node: "b", input: "x" } }).operations, [], "no output, no connection");
	const [insert] = connect(document, { id: "n", from: { node: "a", output: "value" }, to: { node: "d" } }).operations;
	assert.deepEqual(insert.value, { from: { node: "a", output: "value" }, to: { node: "d", input: "value" }, order: "V" });
});

test("merging moves the first node's connections to the second and deletes the first", async () => {
	const { mergeNodes } = await import("../core/edits.js");
	const rect = await import("../components/rect/rect.js");
	const circle = await import("../components/circle/circle.js");
	const frame = await import("../components/frame/frame.js");
	const number = await import("../components/number/number.js");
	const components = { rect, circle, frame, number };
	const links = (document) => Object.entries(document.edges).map(([id, e]) => `${id}:${e.from.node}.${e.from.output}>${e.to.node}.${e.to.input}`).sort();
	const document = {
		nodes: {
			n: { component: "number", x: 0, y: 0, data: { key: "size" } },
			r: { component: "rect", x: 0, y: 0, data: {} },
			s: { component: "rect", x: 0, y: 0, data: {} },
			c: { component: "circle", x: 0, y: 0, data: {} },
			f: { component: "frame", x: 0, y: 0, data: {} },
		},
		edges: {
			a: { from: { node: "n", output: "size" }, to: { node: "r", input: "x" } },
			b: { from: { node: "r", output: "marks" }, to: { node: "f", input: "marks" } },
			d: { from: { node: "s", output: "marks" }, to: { node: "f", input: "marks" } },
		},
	};
	const merged = applyTransaction(document, mergeNodes(document, components, ["r", "s"]));
	assert.equal(merged.nodes.r, undefined);
	assert.deepEqual(links(merged), ["a:n.size>s.x", "d:s.marks>f.marks"], "the duplicate connection into the frame is dropped");
	assert.equal(mergeNodes(document, components, ["r", "c"]), null, "different components don't merge");
	const taken = { ...document, edges: { ...document.edges, e: { from: { node: "n", output: "size" }, to: { node: "s", input: "x" } }, g: { from: { node: "c", output: "marks" }, to: { node: "f", input: "marks" } } } };
	const n2 = { ...taken, nodes: { ...taken.nodes, m: { component: "number", x: 0, y: 0, data: { key: "size" } } }, edges: { ...taken.edges, e: { from: { node: "m", output: "size" }, to: { node: "s", input: "x" } } } };
	assert.equal(mergeNodes(n2, components, ["r", "s"]), null, "s's x input is already taken");
});

test("a node passing through hands on what it receives instead of transforming it, and toggles back", async () => {
	const { passThroughNodes } = await import("../core/edits.js");
	const { evaluate } = await import("../core/evaluate.js");
	const add = await import("../components/add/add.js");
	const rect = await import("../components/rect/rect.js");
	const grain = await import("../components/grain/grain.js");
	const number = await import("../components/number/number.js");
	const components = { add, rect, grain, number };
	const document = {
		nodes: {
			n: { component: "number", x: 0, y: 0, data: { value: 3 } },
			a: { component: "add", x: 0, y: 0, data: { amount: 10 } },
			r: { component: "rect", x: 0, y: 0, data: {} },
			g: { component: "grain", x: 0, y: 0, data: {} },
		},
		edges: {
			e: { from: { node: "n", output: "value" }, to: { node: "a", input: "value" } },
			m: { from: { node: "r", output: "marks" }, to: { node: "g", input: "marks" } },
		},
		variables: {},
		functions: {},
	};
	assert.equal(evaluate(document, components).a.outputs.value, 13);
	const through = applyTransaction(document, passThroughNodes(document, ["a", "g"]));
	const results = evaluate(through, components);
	assert.equal(results.a.outputs.value, 3, "add's collecting value input passes on its first value");
	assert.deepEqual(results.g.outputs.marks, results.r.outputs.marks, "grain hands on the marks it got");
	assert.equal(results.g.outputs.handle, undefined, "no input carries a handle");
	const back = applyTransaction(through, passThroughNodes(through, ["a", "g"]));
	assert.equal(back.nodes.a.passThrough, undefined);
});

test("connecting matching ports joins each output to the input of its name, skipping taken inputs and other kinds", async () => {
	const { connectMatching } = await import("../core/edits.js");
	const circle = await import("../components/circle/circle.js");
	const number = await import("../components/number/number.js");
	const components = { circle, number };
	const document = sketch();
	let next = 0;
	const newId = () => `e${next++}`;
	const numbers = connectMatching(document, components, ["a", "d"], { outputs: ["value"], inputs: ["value"] }, { newId });
	assert.deepEqual(numbers.operations.map((op) => op.value), [{ from: { node: "a", output: "value" }, to: { node: "d", input: "value" }, order: "V" }]);
	const taken = { ...document, edges: { ...document.edges, ad: { from: { node: "b", output: "value" }, to: { node: "d", input: "value" } } } };
	assert.equal(connectMatching(taken, components, ["a", "d"], { outputs: ["value"], inputs: ["value"] }, { newId }), null, "d's value is already wired");
	assert.equal(connectMatching(document, components, ["a", "b"], { outputs: ["value"], inputs: ["fill", "x"] }, { newId }), null, "no output of a shares a name with an input of b");
	const tint = { ...document, nodes: { ...document.nodes, t: { component: "tint", x: 0, y: 0, data: {} } } };
	const kinds = { ...components, tint: { outputs: { fill: { kind: "number" }, radius: { kind: "number" } } } };
	const mixed = connectMatching(tint, kinds, ["t", "b"], { outputs: ["fill", "radius"], inputs: ["fill", "radius"] }, { newId });
	assert.equal(mixed, null, "b's radius is taken by a, and a number doesn't go into a colour");
	const collecting = connectMatching(document, { ...components, frame: await import("../components/frame/frame.js") }, ["b", "c"], { outputs: ["marks", "handle"], inputs: ["marks", "handle"] }, { newId });
	assert.deepEqual(collecting.operations.map((op) => op.value.to.input), ["handle"], "marks is already joined to c, handle collects");
	assert.equal(connectMatching(document, components, ["a", "a"], { outputs: ["value"], inputs: ["value"] }, { newId }), null, "not to itself");
});

// ---- ties
import { tieEdges } from "../core/edits.js";

test("tying edges inserts the tie and puts it on each edge, as one transaction", () => {
	const transaction = tieEdges(sketch(), ["ab", "bc"], { id: "t1", x: 300, y: 40 });
	const after = applyTransaction(sketch(), transaction);

	assert.equal(transaction.name, "tie edges");
	assert.deepEqual(after.ties, { t1: { x: 300, y: 40 } });
	assert.deepEqual(after.edges.ab.ties, ["t1"]);
	assert.deepEqual(after.edges.bc.ties, ["t1"]);
});

test("a tie goes into an edge's list at the stretch it was crossed on", () => {
	const doc = { ...sketch(), ties: { t1: { x: 0, y: 0 }, t2: { x: 9, y: 9 } } };
	doc.edges.ab.ties = ["t1", "t2"];
	const after = applyTransaction(doc, tieEdges(doc, ["ab"], { id: "t3", x: 5, y: 5, crossings: { ab: 1 } }));

	assert.deepEqual(after.edges.ab.ties, ["t1", "t3", "t2"]);
	assert.deepEqual(Object.keys(after.ties), ["t1", "t2", "t3"]);
});

test("adding edges to an existing tie changes only membership, skipping edges already in it", () => {
	const doc = { ...sketch(), ties: { t1: { x: 1, y: 2 } } };
	doc.edges.ab.ties = ["t1"];
	const transaction = tieEdges(doc, ["ab", "bc"], { id: "t1", x: 99, y: 99 });
	const after = applyTransaction(doc, transaction);

	assert.equal(transaction.name, "add to tie");
	assert.deepEqual(after.ties, { t1: { x: 1, y: 2 } });
	assert.deepEqual(after.edges.ab.ties, ["t1"]);
	assert.deepEqual(after.edges.bc.ties, ["t1"]);
});

test("tying no edges does nothing", () => {
	assert.deepEqual(tieEdges(sketch(), [], { id: "t1", x: 0, y: 0 }).operations, []);
	assert.deepEqual(tieEdges(sketch(), ["nope"], { id: "t1", x: 0, y: 0 }).operations, []);
});

test("undoing a tie edit removes the tie and restores the plain edges in one step", () => {
	const doc = sketch();
	const transaction = tieEdges(doc, ["ab", "bc"], { id: "t1", x: 300, y: 40 });
	const { document: tied, inverse } = applyWithInverse(doc, transaction.operations);
	assert.ok(tied.ties.t1);
	assert.deepEqual(applyWithInverse(tied, inverse).document, doc);
});

// ---- ties never outlive their edges
const tied = () => {
	const doc = sketch();
	doc.ties = { t1: { x: 300, y: 40 }, t2: { x: 10, y: 10 } };
	doc.edges.ab.ties = ["t1", "t2"];
	doc.edges.bc.ties = ["t1"];
	return doc;
};

test("deleting the last edge through a tie removes the tie, and one undo restores both", async () => {
	const { removeEdges } = await import("../core/edits.js");
	const doc = tied();
	const one = applyTransaction(doc, removeEdges(doc, ["ab"]));
	assert.deepEqual(Object.keys(one.ties), ["t1"], "t1 still has bc; t2 had only ab");
	const both = removeEdges(doc, ["ab", "bc"]);
	const { document: after, inverse } = applyWithInverse(doc, both.operations);
	assert.deepEqual(after.ties, {});
	assert.deepEqual(applyWithInverse(after, inverse).document, doc);
});

test("deleting a node removes ties held only by its edges", () => {
	const after = applyTransaction(tied(), removeNodes(tied(), ["a"]));
	assert.deepEqual(Object.keys(after.ties), ["t1"]);
	assert.deepEqual(applyTransaction(tied(), removeNodes(tied(), ["d"])).ties, tied().ties);
});

test("edits on a Document with no ties still work", () => {
	assert.equal(applyTransaction(sketch(), removeNodes(sketch(), ["b"])).ties, undefined);
});

test("replacing a node keeps the ties of the edges it keeps and removes those of dropped ones", async () => {
	const { replaceNodes } = await import("../core/edits.js");
	const rect = await import("../components/rect/rect.js");
	const circle = await import("../components/circle/circle.js");
	const frame = await import("../components/frame/frame.js");
	const number = await import("../components/number/number.js");
	const components = { rect, circle, frame, number };
	const document = {
		nodes: {
			n: { component: "number", x: 0, y: 0, data: {} },
			r: { component: "rect", x: 0, y: 0, data: {} },
			f: { component: "frame", x: 100, y: 0, data: {} },
		},
		edges: {
			a: { from: { node: "n", output: "value" }, to: { node: "r", input: "width" }, ties: ["t2"] },
			b: { from: { node: "r", output: "marks" }, to: { node: "f", input: "marks" }, ties: ["t1"] },
		},
		ties: { t1: { x: 0, y: 0 }, t2: { x: 5, y: 5 } },
	};
	let n = 0;
	const result = replaceNodes(document, components, ["r"], { component: "circle", newId: () => `n${n++}` });
	const after = applyTransaction(document, result.transaction);
	assert.deepEqual(Object.keys(after.ties), ["t1"], "the width edge is dropped with its tie");
	const [kept] = Object.values(after.edges);
	assert.deepEqual(kept.ties, ["t1"]);
});

test("a node spliced onto tied edges leaves the new edges untied and removes emptied ties", async () => {
	const { addNodeOnEdges } = await import("../core/edits.js");
	const group = await import("../components/group.js");
	const rect = await import("../components/rect/rect.js");
	const frame = await import("../components/frame/frame.js");
	const document = {
		nodes: { r: { component: "rect", x: 0, y: 0, data: {} }, f: { component: "frame", x: 100, y: 100, data: {} } },
		edges: {
			rm: { from: { node: "r", output: "marks" }, to: { node: "f", input: "marks" }, ties: ["t1"] },
			rh: { from: { node: "r", output: "handle" }, to: { node: "f", input: "handle" }, ties: ["t1", "t2"] },
		},
		ties: { t1: { x: 0, y: 0 }, t2: { x: 1, y: 1 } },
	};
	let n = 0;
	const { transaction } = addNodeOnEdges(document, { group, rect, frame }, ["rm"], { component: "group", newId: () => `n${n++}` });
	const after = applyTransaction(document, transaction);
	assert.deepEqual(Object.keys(after.ties), ["t1", "t2"], "rh still holds both");
	assert.deepEqual(Object.values(after.edges).filter((e) => e.ties).length, 1, "only rh is tied");
	const lone = { ...document, edges: { rm: document.edges.rm }, ties: { t1: document.ties.t1 } };
	const solo = applyTransaction(lone, addNodeOnEdges(lone, { group, rect, frame }, ["rm"], { component: "group", newId: () => `m${n++}` }).transaction);
	assert.deepEqual(solo.ties, {}, "the tie lost its last edge");
	assert.ok(Object.values(solo.edges).every((e) => !e.ties));
});

test("merging nodes keeps the ties of moved edges and removes those of dropped ones", async () => {
	const { mergeNodes } = await import("../core/edits.js");
	const rect = await import("../components/rect/rect.js");
	const frame = await import("../components/frame/frame.js");
	const document = {
		nodes: {
			r: { component: "rect", x: 0, y: 0, data: {} },
			s: { component: "rect", x: 0, y: 0, data: {} },
			f: { component: "frame", x: 0, y: 0, data: {} },
		},
		edges: {
			b: { from: { node: "r", output: "marks" }, to: { node: "f", input: "marks" }, ties: ["t1"] },
			d: { from: { node: "s", output: "marks" }, to: { node: "f", input: "marks" } },
		},
		ties: { t1: { x: 0, y: 0 } },
	};
	const after = applyTransaction(document, mergeNodes(document, { rect, frame }, ["r", "s"]));
	assert.deepEqual(after.ties, {}, "b duplicates d, so it is dropped with its tie");
});

test("muting, reordering and swapping keep the ties of the edges they rebuild", async () => {
	const { muteEdges, reorderEdges, swapConnections } = await import("../core/edits.js");
	const doc = tied();
	assert.deepEqual(applyTransaction(doc, muteEdges(doc, ["ab"])).ties, doc.ties);
	const reordered = applyTransaction(doc, reorderEdges(doc, ["bc", "ab"]));
	assert.deepEqual(reordered.edges.ab.ties, ["t1", "t2"]);
	assert.deepEqual(reordered.ties, doc.ties);
	const circle = await import("../components/circle/circle.js");
	const rect = await import("../components/rect/rect.js");
	const frame = await import("../components/frame/frame.js");
	const swapDoc = {
		nodes: { r: { component: "rect", x: 0, y: 0, data: {} }, c: { component: "circle", x: 0, y: 0, data: {} }, f: { component: "frame", x: 0, y: 0, data: {} } },
		edges: { b: { from: { node: "r", output: "marks" }, to: { node: "f", input: "marks" }, ties: ["t1"] } },
		ties: { t1: { x: 0, y: 0 } },
	};
	const swapped = applyTransaction(swapDoc, swapConnections(swapDoc, { rect, circle, frame }, ["r", "c"]));
	assert.deepEqual(swapped.edges.b.ties, ["t1"]);
	assert.deepEqual(swapped.ties, swapDoc.ties);
});

test("connecting adds untied edges and leaves ties alone", async () => {
	const { connect } = await import("../core/edits.js");
	const doc = tied();
	const after = applyTransaction(doc, connect(doc, { id: "n", from: { node: "a", output: "value" }, to: { node: "d", input: "value" } }));
	assert.equal(after.edges.n.ties, undefined);
	assert.deepEqual(after.ties, doc.ties);
});

// ---- selecting, moving and deleting ties

import { moveTies, removeTies } from "../core/edits.js";

const selectable = () => {
	const doc = { ...sketch(), ties: { t1: { x: 10, y: 20 }, t2: { x: 50, y: 60 } } };
	doc.edges.ab.ties = ["t1", "t2"];
	doc.edges.bc.ties = ["t1"];
	return doc;
};

test("moving ties shifts only the listed ties, as one transaction", () => {
	const transaction = moveTies(selectable(), ["t1"], 5, -3);
	const after = applyTransaction(selectable(), transaction);

	assert.equal(transaction.name, "move ties");
	assert.deepEqual(after.ties, { t1: { x: 15, y: 17 }, t2: { x: 50, y: 60 } });
	assert.deepEqual(after.edges, selectable().edges);
});

test("moving a tie that doesn't exist does nothing", () => {
	assert.deepEqual(moveTies(selectable(), ["nope"], 5, 5).operations, []);
});

test("removing a tie strips it from every edge's list, leaving the edges untied", () => {
	const transaction = removeTies(selectable(), ["t1"]);
	const after = applyTransaction(selectable(), transaction);

	assert.equal(transaction.name, "delete ties");
	assert.deepEqual(after.ties, { t2: { x: 50, y: 60 } });
	assert.deepEqual(after.edges.ab.ties, ["t2"]);
	assert.equal("ties" in after.edges.bc, false, "an emptied list is dropped");
	assert.deepEqual(after.edges.ab.from, selectable().edges.ab.from);
});

test("removing several ties at once, and one undo brings them back", () => {
	const doc = selectable();
	const { document: after, inverse } = applyWithInverse(doc, removeTies(doc, ["t1", "t2"]).operations);

	assert.deepEqual(after.ties, {});
	assert.equal("ties" in after.edges.ab, false);
	assert.deepEqual(applyWithInverse(after, inverse).document, doc);
});

test("removing a tie that doesn't exist does nothing", () => {
	assert.deepEqual(removeTies(selectable(), ["nope"]).operations, []);
});

// ---- copy, paste and duplicate keep ties

// a → b and a → c through one tie t, plus d → c untied.
const bundled = () => ({
	nodes: {
		a: { component: "number", x: 0, y: 0, data: {} },
		b: { component: "circle", x: 200, y: 0, data: {} },
		c: { component: "circle", x: 200, y: 100, data: {} },
		d: { component: "number", x: 0, y: 200, data: {} },
	},
	edges: {
		ab: { from: { node: "a", output: "value" }, to: { node: "b", input: "radius" }, ties: ["t"] },
		ac: { from: { node: "a", output: "value" }, to: { node: "c", input: "radius" }, ties: ["t"] },
		dc: { from: { node: "d", output: "value" }, to: { node: "c", input: "x" } },
	},
	ties: { t: { x: 100, y: 50 } },
	variables: {},
	functions: {},
});
const counter = (prefix) => {
	let n = 0;
	return () => `${prefix}${++n}`;
};

test("copying carries the ties held by a copied edge, and pasting gives them new ids, offset", () => {
	const clipboard = copyNodes(bundled(), ["a", "b"]);
	assert.deepEqual(clipboard.ties, { t: { x: 100, y: 50 } });

	const { transaction } = pasteNodes(bundled(), clipboard, { dx: 10, dy: 20, newId: counter("n") });
	const after = applyTransaction(bundled(), transaction);
	const pasted = Object.entries(after.edges).filter(([id]) => !(id in bundled().edges));
	assert.equal(pasted.length, 1);
	const [tie] = pasted[0][1].ties;
	assert.notEqual(tie, "t");
	assert.deepEqual(after.ties[tie], { x: 110, y: 70 });
	assert.deepEqual(after.ties.t, { x: 100, y: 50 });
	assert.deepEqual(after.edges.ab.ties, ["t"]);
});

test("pasting ties into a Document without any creates the ties map", () => {
	const clipboard = copyNodes(bundled(), ["a", "b"]);
	const target = { nodes: {}, edges: {}, variables: {}, functions: {} };
	const after = applyTransaction(target, pasteNodes(target, clipboard, { dx: 0, dy: 0, newId: counter("n") }).transaction);
	const [edge] = Object.values(after.edges);
	assert.deepEqual(Object.keys(after.ties), edge.ties);
});

test("pasting untied edges adds no ties", () => {
	const clipboard = copyNodes(sketch(), ["a", "b"]);
	assert.equal(clipboard.ties, undefined);
	const after = applyTransaction(sketch(), pasteNodes(sketch(), clipboard, { dx: 0, dy: 0, newId: counter("n") }).transaction);
	assert.equal(after.ties, undefined);
});

test("duplicating copies ties for inside edges and leaves outside edges on the original tie", () => {
	// duplicate a and b: ab is inside (both ends), ac is outside (c stays).
	const { transaction } = duplicateNodes(bundled(), ["a", "b"], { dx: 0, dy: 300, newId: counter("n") });
	const after = applyTransaction(bundled(), transaction);
	const added = Object.entries(after.edges).filter(([id]) => !(id in bundled().edges));
	const inside = added.find(([, e]) => e.to.node !== "c")[1];
	const outside = added.find(([, e]) => e.to.node === "c")[1];

	assert.equal(inside.ties.length, 1);
	assert.notEqual(inside.ties[0], "t");
	assert.deepEqual(after.ties[inside.ties[0]], { x: 100, y: 350 });
	assert.deepEqual(outside.ties, ["t"]);
});

test("duplicating a node fed by a bundle adds its edges to that bundle", () => {
	const { transaction } = duplicateNodes(bundled(), ["b"], { dx: 0, dy: 300, newId: counter("n") });
	const after = applyTransaction(bundled(), transaction);
	const added = Object.entries(after.edges).filter(([id]) => !(id in bundled().edges));
	assert.deepEqual(added.map(([, e]) => e.ties), [["t"]]);
	assert.deepEqual(Object.keys(after.ties), ["t"]);
});

// ---- ties move with nodes

// a → b and a → c through shared tie t (x), and d → e through its own tie u (y); f is an outsider.
const roaming = () => ({
	nodes: {
		a: { component: "number", x: 0, y: 0, data: {} },
		b: { component: "circle", x: 200, y: 0, data: {} },
		c: { component: "circle", x: 200, y: 100, data: {} },
		d: { component: "number", x: 0, y: 300, data: {} },
		e: { component: "circle", x: 200, y: 300, data: {} },
	},
	edges: {
		ab: { from: { node: "a", output: "value" }, to: { node: "b", input: "radius" }, ties: ["t"] },
		ac: { from: { node: "a", output: "value" }, to: { node: "c", input: "radius" }, ties: ["t"] },
		de: { from: { node: "d", output: "value" }, to: { node: "e", input: "radius" }, ties: ["u"] },
	},
	ties: { t: { x: 100, y: 50 }, u: { x: 100, y: 300 } },
	variables: {},
	functions: {},
});

test("moving a self-contained subgraph carries its ties along", () => {
	const after = applyTransaction(roaming(), moveNodes(roaming(), ["a", "b", "c"], 10, 20));
	assert.deepEqual(after.ties.t, { x: 110, y: 70 });
	assert.deepEqual(after.ties.u, { x: 100, y: 300 });
	assert.deepEqual(after.edges.ab.ties, ["t"]);
	assert.deepEqual(after.edges.ac.ties, ["t"]);
});

test("moving one of several nodes fed by a bundle leaves the shared tie in place", () => {
	const after = applyTransaction(roaming(), moveNodes(roaming(), ["a", "b"], 10, 20));
	assert.deepEqual(after.ties.t, { x: 100, y: 50 });
});

test("moving a node leaves ties of unrelated edges alone, and one undo reverts nodes and ties", () => {
	const doc = roaming();
	const { document: after, inverse } = applyWithInverse(doc, moveNodes(doc, ["d", "e", "a", "b", "c"], 5, 5).operations);
	assert.deepEqual(after.ties, { t: { x: 105, y: 55 }, u: { x: 105, y: 305 } });
	assert.deepEqual(applyWithInverse(after, inverse).document, doc);
});


// ---- changing a tie's edges
import { untieEdge } from "../core/edits.js";

const wired = () => {
	const doc = sketch();
	doc.ties = { w1: { x: 300, y: 40 }, w2: { x: 10, y: 10 } };
	doc.edges.ab.ties = ["w1", "w2"];
	doc.edges.bc.ties = ["w1"];
	return doc;
};

test("untying an edge takes it out of that tie only; the tie and the other ties stay", () => {
	const doc = wired();
	const transaction = untieEdge(doc, "ab", "w1");
	const after = applyTransaction(doc, transaction);
	assert.equal(transaction.name, "untie edge");
	assert.deepEqual(after.edges.ab.ties, ["w2"]);
	assert.deepEqual(after.edges.bc.ties, ["w1"]);
	assert.deepEqual(Object.keys(after.ties), ["w1", "w2"]);
});

test("untying an edge's only tie leaves it plain; untying the last edge removes the tie, in one transaction", () => {
	const doc = wired();
	const after = applyTransaction(doc, untieEdge(doc, "bc", "w1"));
	assert.equal("ties" in after.edges.bc, false);
	assert.ok(after.ties.w1, "ab still holds w1");

	const single = applyTransaction(doc, untieEdge(doc, "ab", "w2"));
	assert.deepEqual(Object.keys(single.ties), ["w1"]);
	assert.deepEqual(single.edges.ab.ties, ["w1"]);

	const { document: gone, inverse } = applyWithInverse(doc, untieEdge(doc, "ab", "w2").operations);
	assert.equal(gone.ties.w2, undefined);
	assert.deepEqual(applyWithInverse(gone, inverse).document, doc);
});

test("untying an edge from a tie it is not in does nothing", () => {
	assert.deepEqual(untieEdge(wired(), "bc", "w2").operations, []);
	assert.deepEqual(untieEdge(wired(), "nope", "w1").operations, []);
});

test("adding an edge to an existing tie keeps the tie where it is and puts it in the edge's list at the crossed stretch", () => {
	const doc = wired();
	doc.edges.cd = { from: { node: "c", output: "x" }, to: { node: "d", input: "y" }, ties: ["w2"] };
	const after = applyTransaction(doc, tieEdges(doc, ["cd", "ab"], { id: "w1", x: 0, y: 0, crossings: { cd: 0, ab: 0 } }));
	assert.deepEqual(after.ties.w1, { x: 300, y: 40 });
	assert.deepEqual(after.edges.cd.ties, ["w1", "w2"]);
	assert.deepEqual(after.edges.ab.ties, ["w1", "w2"], "ab was already in w1: skipped");
});

// ---- ⌫ on a selection: nodes, edges and ties in one transaction
import { removeSelection } from "../core/edits.js";

// two edges, ab and bc, through one tie t, plus a second tie u on ab alone.
const bundle = () => {
	const doc = sketch();
	doc.ties = { t: { x: 100, y: 0 }, u: { x: 50, y: 0 } };
	doc.edges.ab.ties = ["u", "t"];
	doc.edges.bc.ties = ["t"];
	return doc;
};
const applies = (doc, transaction) => {
	const { document: after, inverse } = applyWithInverse(doc, transaction.operations);
	assert.deepEqual(applyWithInverse(after, inverse).document, doc, "one undo restores everything");
	const held = new Set(Object.values(after.edges).flatMap((edge) => edge.ties ?? []));
	assert.deepEqual(Object.keys(after.ties ?? {}).filter((tie) => !held.has(tie)), [], "no tie is left without an edge");
	return after;
};

test("deleting edges together with the tie they all run through removes the tie once", () => {
	const doc = bundle();
	const after = applies(doc, removeSelection(doc, { nodes: [], edges: ["ab", "bc"], ties: ["t"] }));
	assert.deepEqual(after.edges, {});
	assert.deepEqual(after.ties, {});
});

test("deleting nodes together with a tie their edges empty removes the tie once", () => {
	const doc = bundle();
	const after = applies(doc, removeSelection(doc, { nodes: ["a", "c"], edges: [], ties: ["t"] }));
	assert.deepEqual(Object.keys(after.nodes), ["b", "d"]);
	assert.deepEqual(after.ties, {});
});

test("a node and an edge that split a tie's edges between them leave no empty tie", () => {
	const doc = bundle();
	const after = applies(doc, removeSelection(doc, { nodes: ["a"], edges: ["bc"], ties: [] }));
	assert.deepEqual(after.edges, {});
	assert.deepEqual(after.ties, {});
});

test("a selected tie alone comes off its edges, which stay", () => {
	const doc = bundle();
	const after = applies(doc, removeSelection(doc, { nodes: [], edges: [], ties: ["t"] }));
	assert.deepEqual(after.edges.ab.ties, ["u"]);
	assert.equal(after.edges.bc.ties, undefined);
	assert.deepEqual(Object.keys(after.ties), ["u"]);
});

test("deleting a selection drops an edge listed with its node once", () => {
	const doc = bundle();
	const after = applies(doc, removeSelection(doc, { nodes: ["b"], edges: ["ab"], ties: [] }));
	assert.deepEqual(after.edges, {});
});

// ---- moving a selection: ties ride with their nodes, or alone when selected
test("a tie both selected and carried by the moving nodes moves once", () => {
	const doc = bundle();
	doc.ties = { t: { x: 100, y: 0 } };
	doc.edges.ab.ties = ["t"];
	doc.edges.bc.ties = ["t"];
	const after = applyTransaction(doc, moveNodes(doc, ["a", "b", "c"], 10, 5, { ties: ["t"] }));
	assert.deepEqual(after.ties.t, { x: 110, y: 5 });
});

test("a selected tie that no moving node carries moves with the selection", () => {
	const doc = bundle();
	const after = applyTransaction(doc, moveNodes(doc, ["a"], 10, 5, { ties: ["t"] }));
	assert.deepEqual(after.ties.t, { x: 110, y: 5 });
	assert.deepEqual(after.nodes.a, { ...doc.nodes.a, x: 10, y: 5 });
	const alone = moveNodes(doc, [], 10, 5, { ties: ["t"] });
	assert.equal(alone.name, "move ties");
});

// ---- review fixes: dangling tie ids
test("a tie crossed after the last live tie goes after it even when the list holds a dangling id", () => {
	const doc = { ...sketch(), ties: { t1: { x: 0, y: 0 } } };
	doc.edges.ab.ties = ["gone", "t1"];
	const after = applyTransaction(doc, tieEdges(doc, ["ab"], { id: "n", x: 1, y: 1, crossings: { ab: 1 } }));
	assert.deepEqual(after.edges.ab.ties, ["gone", "t1", "n"]);
	const before = applyTransaction(doc, tieEdges(doc, ["ab"], { id: "n", x: 1, y: 1, crossings: { ab: 0 } }));
	assert.deepEqual(before.edges.ab.ties, ["gone", "n", "t1"]);
});

test("pasting an edge whose tie the clipboard doesn't carry leaves it untied, even if the Document has that id", () => {
	const source = { ...sketch(), ties: {} };
	source.edges.ab.ties = ["t1"]; // dangling
	const clipboard = copyNodes(source, ["a", "b"]);
	const target = { ...sketch(), ties: { t1: { x: 0, y: 0 } } };
	let n = 0;
	const { transaction } = pasteNodes(target, clipboard, { dx: 10, dy: 10, newId: () => `p${n++}` });
	const after = applyTransaction(target, transaction);
	assert.ok(Object.values(after.edges).every((edge) => !edge.ties?.includes("t1") || edge === target.edges.ab));
	const pasted = Object.entries(after.edges).filter(([id]) => !(id in target.edges));
	assert.ok(pasted.every(([, edge]) => !edge.ties));
});

test("duplicating nodes keeps only ties that were cloned on the copies of inside edges", () => {
	const doc = { ...sketch(), ties: {} };
	doc.edges.ab.ties = ["dangling"];
	let n = 0;
	const { transaction } = duplicateNodes(doc, ["a", "b"], { dx: 10, dy: 10, newId: () => `p${n++}` });
	const after = applyTransaction(doc, transaction);
	const copies = Object.entries(after.edges).filter(([id]) => !(id in doc.edges));
	assert.ok(copies.every(([, edge]) => !edge.ties));
});

// ---- References survive copy, paste and duplicate (ADR 0011)

// colour k feeds path p's fill through a Reference; p also reads number a through a drawn edge.
const referenced = () => ({
	nodes: {
		k: { component: "color", x: 0, y: 0, data: {} },
		p: { component: "path", x: 200, y: 0, data: {} },
		a: { component: "number", x: 0, y: 200, data: {} },
	},
	edges: {
		kp: { from: { node: "k", output: "value" }, to: { node: "p", input: "fill" }, reference: true },
		ap: { from: { node: "a", output: "value" }, to: { node: "p", input: "width" } },
	},
	variables: {},
	functions: {},
});
const added = (before, after) => Object.entries(after.edges).filter(([id]) => !(id in before.edges)).map(([, edge]) => edge);

test("copying a node carries the References into it from nodes outside the copy, not the drawn edges", () => {
	const clipboard = copyNodes(referenced(), ["p"]);
	assert.deepEqual(clipboard.edges, [referenced().edges.kp]);
});

test("pasting a copied node keeps its Reference pointing at the same source", () => {
	const clipboard = copyNodes(referenced(), ["p"]);
	const { transaction, ids } = pasteNodes(referenced(), clipboard, { dx: 10, dy: 10, newId: counter("n") });
	const [edge] = added(referenced(), applyTransaction(referenced(), transaction));
	assert.deepEqual(edge, { from: { node: "k", output: "value" }, to: { node: ids[0], input: "fill" }, reference: true, order: "V" });
});

test("pasting source and target together points the Reference at the pasted source", () => {
	const clipboard = copyNodes(referenced(), ["k", "p"]);
	const { transaction, ids } = pasteNodes(referenced(), clipboard, { dx: 10, dy: 10, newId: counter("n") });
	const [edge] = added(referenced(), applyTransaction(referenced(), transaction));
	assert.deepEqual(edge, { from: { node: ids[0], output: "value" }, to: { node: ids[1], input: "fill" }, reference: true, order: "V" });
});

test("pasting into a Document without the source keeps the Reference, broken, and it revives when the source appears", () => {
	const clipboard = copyNodes(referenced(), ["p"]);
	const target = { nodes: {}, edges: {}, variables: {}, functions: {} };
	const after = applyTransaction(target, pasteNodes(target, clipboard, { dx: 0, dy: 0, newId: counter("n") }).transaction);
	const [edge] = Object.values(after.edges);
	assert.equal(edge.from.node, "k");
	assert.equal(edge.reference, true);
	assert.equal(after.nodes.k, undefined);
});

test("duplicating a node repeats its References, duplicating both joins the copies", () => {
	const one = duplicateNodes(referenced(), ["p"], { dx: 0, dy: 300, newId: counter("n") });
	const fills = added(referenced(), applyTransaction(referenced(), one.transaction)).filter((edge) => edge.to.input === "fill");
	assert.deepEqual(fills, [{ from: { node: "k", output: "value" }, to: { node: one.ids[0], input: "fill" }, reference: true, order: "V" }]);

	const both = duplicateNodes(referenced(), ["k", "p"], { dx: 0, dy: 300, newId: counter("n") });
	const [edge] = added(referenced(), applyTransaction(referenced(), both.transaction));
	assert.deepEqual(edge, { from: { node: both.ids[0], output: "value" }, to: { node: both.ids[1], input: "fill" }, reference: true, order: "V" });
});

test("duplicating a source does not repeat its References into nodes left behind", () => {
	const { transaction } = duplicateNodes(referenced(), ["k"], { dx: 0, dy: 300, newId: counter("n") });
	assert.deepEqual(added(referenced(), applyTransaction(referenced(), transaction)), []);
});

test("duplicating without connections drops every edge to a node left behind, keeping only those between the copies", () => {
	let n = 0;
	const lone = duplicateNodes(sketch(), ["b"], { dx: 0, dy: 100, newId: () => `n${++n}`, connections: false });
	const after = applyTransaction(sketch(), lone.transaction);
	assert.deepEqual(after.nodes[lone.ids[0]], { component: "circle", x: 200, y: 100, data: {} });
	assert.deepEqual(after.edges, sketch().edges, "no edge added for a lone copy");

	n = 0;
	const pair = duplicateNodes(sketch(), ["a", "b"], { dx: 0, dy: 100, newId: () => `p${++n}`, connections: false });
	const added = Object.entries(applyTransaction(sketch(), pair.transaction).edges).filter(([id]) => !(id in sketch().edges));
	assert.deepEqual(added.map(([, edge]) => edge), [{ from: { node: pair.ids[0], output: "value" }, to: { node: pair.ids[1], input: "radius" }, order: "V" }]);
});

const kinds = {
	number: { inputs: {}, outputs: { value: { kind: "number" } } },
	circle: { inputs: { radius: { kind: "number" } }, outputs: { marks: { kind: "marks" }, handle: { kind: "handle" } } },
	stamp: { inputs: {}, outputs: { shape: { kind: "marks" } } },
	frame: { inputs: { marks: { kind: "marks", collect: true }, handle: { kind: "handle", collect: true } }, outputs: { marks: { kind: "marks" } } },
};

test("markComponents lists, sorted, the components with a marks output", () => {
	assert.deepEqual(markComponents(kinds), ["circle", "frame", "stamp"]);
});

test("adding a node into a Frame wires its marks into the Frame, its Handle travelling with them, in one transaction", () => {
	const transaction = addNodeIntoFrame(sketch(), kinds, "c", { component: "circle", id: "n", x: 10, y: 20, newId: counter("e") });
	const after = applyTransaction(sketch(), transaction);
	assert.equal(transaction.name, "add circle into c");
	assert.deepEqual(after.nodes.n, { component: "circle", x: 10, y: 20, data: {} });
	const added = Object.entries(after.edges).filter(([id]) => !(id in sketch().edges)).map(([, edge]) => edge);
	assert.deepEqual(added, [{ from: { node: "n", output: "marks" }, to: { node: "c", input: "marks" }, order: "V" }]);
});

test("adding a node into a Frame without a Handle wires only its marks, whatever the output is called", () => {
	const after = applyTransaction(sketch(), addNodeIntoFrame(sketch(), kinds, "c", { component: "stamp", id: "n", x: 0, y: 0, newId: counter("e") }));
	const added = Object.entries(after.edges).filter(([id]) => !(id in sketch().edges)).map(([, edge]) => edge);
	assert.deepEqual(added, [{ from: { node: "n", output: "shape" }, to: { node: "c", input: "marks" }, order: "V" }]);
});

test("adding a node with no marks output into a Frame is refused", () => {
	assert.equal(addNodeIntoFrame(sketch(), kinds, "c", { component: "number", id: "n", x: 0, y: 0, newId: counter("e") }), null);
});

test("muting Handles flags marks edges, keeps them, and muting again unmutes, each one transaction", async () => {
	const { muteHandles } = await import("../core/edits.js");
	const document = { nodes: {}, edges: { a: { from: { node: "c", output: "marks" }, to: { node: "f", input: "marks" } }, b: { from: { node: "d", output: "marks" }, to: { node: "f", input: "marks" }, handlesMuted: true } } };
	const muted = applyTransaction(document, muteHandles(document, ["a", "b"]));
	assert.equal(muteHandles(document, ["a", "b"]).name, "mute Handles");
	assert.deepEqual([muted.edges.a.handlesMuted, muted.edges.b.handlesMuted], [true, true]);
	const unmuted = applyTransaction(muted, muteHandles(muted, ["a", "b"]));
	assert.deepEqual([unmuted.edges.a.handlesMuted, unmuted.edges.b.handlesMuted], [undefined, undefined]);
});
