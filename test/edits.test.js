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

test("a node added on connections splices those it can take, one node for all or one each", async () => {
	const { addNodeOnEdges } = await import("../core/edits.js");
	const { applyTransaction } = await import("../core/operations.js");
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
	assert.deepEqual(links(applyTransaction(document, all.transaction)), [`${g}.marks>f.marks`, `c.marks>${g}.marks`, "r.handle>f.handle", `r.marks>${g}.marks`].sort());

	const each = addNodeOnEdges(document, components, ["rm", "cm"], { component: "group", newId, each: true });
	assert.equal(each.ids.length, 2);
	assert.equal(links(applyTransaction(document, each.transaction)).filter((l) => l.endsWith(">f.marks")).length, 2);

	assert.equal(addNodeOnEdges(document, components, ["rh"], { component: "group", newId }), null, "a group takes no handle");
});

test("replacing a node keeps its place, cluster, shared data and compatible connections", async () => {
	const { replaceNodes } = await import("../core/edits.js");
	const { applyTransaction } = await import("../core/operations.js");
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
	assert.deepEqual(links, [`${id}.handle>f.handle`, `${id}.marks>f.marks`].sort(), "the width connection has no port on a circle; handle and marks carry over");
});

test("swapping two nodes' connections moves each to the same port on the other, only when all fit", async () => {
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
			r: { component: "rect", x: 0, y: 0, data: {} },
			c: { component: "circle", x: 0, y: 0, data: {} },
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

	const unfit = { ...document, edges: { ...document.edges, w: { from: { node: "n", output: "size" }, to: { node: "r", input: "width" } } } };
	assert.equal(swapConnections(unfit, components, ["r", "c"]), null, "a circle has no width input, so nothing moves");
	assert.equal(swapConnections(document, components, ["n", "f"]), null, "a frame has no size output");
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
	assert.deepEqual(insert.value, { from: { node: "a", output: "value" }, to: { node: "d", input: "value" } });
});
