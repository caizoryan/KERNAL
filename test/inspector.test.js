import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../core/evaluate.js";
import { applyTransaction } from "./support/frozen-operations.js";
import { editGesture } from "../core/edit-gesture.js";
import { inspect } from "../core/inspector.js";
import { removeEdges, setReference } from "../core/edits.js";
import * as number from "../components/number/number.js";
import * as circle from "../components/circle/circle.js";
import * as ghost from "../components/ghost/ghost.js";

const components = { number, circle, ghost };

// number n feeds circle c's x; circle c has a stored fill; ghost g has hidden fields.
const sketch = () => ({
	nodes: {
		n: { component: "number", x: 0, y: 0, data: { value: 42 } },
		c: { component: "circle", x: 0, y: 0, data: { fill: "red", radius: 10 } },
		g: { component: "ghost", x: 0, y: 0, data: {} },
	},
	edges: { e: { from: { node: "n", output: "value" }, to: { node: "c", input: "x" } } },
	variables: {},
	functions: {},
});
// What one Inspector row edit commits, run through the edit gesture on a Document.
const setField = (document, nodes, field, value) => {
	let committed = { name: undefined, operations: [] };
	editGesture({ document: () => document, preview() {}, transact: (name, operations) => (committed = { name, operations }) }).row(field)(nodes, value);
	return committed;
};
const inspectNodes = (document, selection) => inspect(document, components, selection, evaluate(document, components, { time: 0 }));

test("one selected node gives one entry per non-hidden field, in schema order, each with a single row", () => {
	const entries = inspectNodes(sketch(), ["c"]);

	assert.deepEqual(entries.map((entry) => entry.name), Object.keys(circle.schema));
	const fill = entries.find((entry) => entry.name === "fill");
	assert.equal(fill.kind, "colour");
	assert.deepEqual(fill.rows, [{ value: "red", nodes: ["c"], wired: false }]);
	assert.deepEqual(entries.find((entry) => entry.name === "radius").rows[0].value, 10);
	assert.equal(entries.find((entry) => entry.name === "stroke").rows[0].value, "black", "unset fields show the schema default");
});

test("a field fed by an edge is a wired row showing the value received", () => {
	const x = inspectNodes(sketch(), ["c"]).find((entry) => entry.name === "x");

	assert.deepEqual(x.rows, [{ value: 42, nodes: ["c"], wired: true, source: "@n.value", reference: false, edges: ["e"] }]);
});

test("hidden fields are left out, and the editor declaration comes with the entry", () => {
	const names = inspectNodes(sketch(), ["g"]).map((entry) => entry.name);
	assert.ok(!names.includes("residue"));
	assert.ok(Object.values(ghost.schema).some((field) => field.hidden), "ghost has a hidden field");

	const radius = inspectNodes(sketch(), ["c"]).find((entry) => entry.name === "radius");
	assert.equal(radius.field.min, 0);
});

test("nothing selected, or only unknown nodes, gives no entries", () => {
	assert.deepEqual(inspectNodes(sketch(), []), []);
	assert.deepEqual(inspectNodes(sketch(), ["missing"]), []);
});

test("setting a field is one named transaction that applies and undoes with the node's stored-or-not state", () => {
	const document = sketch();
	const transaction = setField(document, ["c"], "fill", "blue");
	assert.equal(transaction.name, "set fill");
	assert.equal(applyTransaction(document, transaction).nodes.c.data.fill, "blue");

	const unset = setField(document, ["c"], "strokeWeight", 4);
	assert.equal(applyTransaction(document, unset).nodes.c.data.strokeWeight, 4, "a field not yet stored is inserted");
});

test("several nodes: equal values share a row, wired and unwired never do, and a field only some nodes have stays linked to just those", () => {
	const document = sketch();
	document.nodes.c2 = { component: "circle", x: 0, y: 0, data: { fill: "red" } };
	document.nodes.c3 = { component: "circle", x: 0, y: 0, data: { fill: "blue", x: 7 } };
	document.nodes.n2 = { component: "number", x: 0, y: 0, data: {} };
	document.edges.e2 = { from: { node: "n", output: "value" }, to: { node: "c3", input: "y" } };

	const entries = inspectNodes(document, ["c", "c2", "c3", "n2"]);
	const rows = (name) => entries.find((entry) => entry.name === name).rows;
	assert.deepEqual(rows("fill"), [
		{ value: "red", nodes: ["c", "c2"], wired: false },
		{ value: "blue", nodes: ["c3"], wired: false },
	]);
	assert.deepEqual(rows("value"), [{ value: 1, nodes: ["n2"], wired: false }]);
	assert.deepEqual(rows("x"), [
		{ value: 42, nodes: ["c"], wired: true, source: "@n.value", reference: false, edges: ["e"] },
		{ value: 100, nodes: ["c2"], wired: false },
		{ value: 7, nodes: ["c3"], wired: false },
	]);
});

import * as rect from "../components/rect/rect.js";

test("circle and rect with different fills: fill appears once with a row per node; radius links only the circle", () => {
	const document = sketch();
	document.nodes.r = { component: "rect", x: 0, y: 0, data: { fill: "green" } };
	const entries = inspect(document, { ...components, rect }, ["c", "r"], {});

	assert.equal(entries.filter((entry) => entry.name === "fill").length, 1);
	assert.deepEqual(entries.find((entry) => entry.name === "fill").rows, [
		{ value: "red", nodes: ["c"], wired: false },
		{ value: "green", nodes: ["r"], wired: false },
	]);
	assert.deepEqual(entries.find((entry) => entry.name === "radius").rows, [{ value: 10, nodes: ["c"], wired: false }]);
});

test("two circles with the same fill and a rect with another give two rows, one linked to both circles", () => {
	const document = sketch();
	document.nodes.c2 = { component: "circle", x: 0, y: 0, data: { fill: "red" } };
	document.nodes.r = { component: "rect", x: 0, y: 0, data: { fill: "green" } };
	const fill = inspect(document, { ...components, rect }, ["c", "c2", "r"], {}).find((entry) => entry.name === "fill");

	assert.deepEqual(fill.rows.map((row) => row.nodes), [["c", "c2"], ["r"]]);
});

test("a field of the same name but a different kind stays a separate entry", () => {
	const left = { schema: { size: { kind: "number", default: 1 } } };
	const right = { schema: { size: { kind: "string", default: "big" } } };
	const document = { nodes: { a: { component: "left", data: {} }, b: { component: "right", data: {} } }, edges: {} };
	const entries = inspect(document, { left, right }, ["a", "b"], {});

	assert.deepEqual(entries.map((entry) => [entry.name, entry.kind, entry.rows.map((row) => row.nodes)]), [
		["size", "number", [["a"]]],
		["size", "string", [["b"]]],
	]);
});

test("the editor declaration comes from the first node's field", () => {
	const left = { schema: { size: { kind: "number", default: 1, max: 5 } } };
	const right = { schema: { size: { kind: "number", default: 1, max: 99 } } };
	const document = { nodes: { a: { component: "left", data: {} }, b: { component: "right", data: {} } }, edges: {} };

	assert.equal(inspect(document, { left, right }, ["a", "b"], {})[0].field.max, 5);
	assert.equal(inspect(document, { left, right }, ["b", "a"], {})[0].field.max, 99);
});

test("editing a shared row changes every linked node in one transaction that applies and undoes together", () => {
	const document = sketch();
	document.nodes.c2 = { component: "circle", x: 0, y: 0, data: { fill: "red" } };
	document.nodes.r = { component: "rect", x: 0, y: 0, data: {} };
	const row = inspectNodes(document, ["c", "c2"]).find((entry) => entry.name === "fill").rows[0];

	const transaction = setField(document, row.nodes, "fill", "blue");
	const after = applyTransaction(document, transaction);
	assert.deepEqual([after.nodes.c.data.fill, after.nodes.c2.data.fill, after.nodes.r.data.fill], ["blue", "blue", undefined]);
	assert.equal(transaction.operations.length, 2);
});

test("collecting colour lists expose their kind for colour previews", async () => {
	const { connections } = await import("../core/inspector.js");
	const swirl = await import("../components/swirl/swirl.js");
	const colour = await import("../components/colour/colour.js");
	const document = {
		nodes: { s: { component: "swirl", data: {} }, a: { component: "colour", data: { h: 0, s: 100, l: 50 } }, b: { component: "colour", data: { h: 240, s: 100, l: 50 } } },
		edges: Object.fromEntries(["a", "b"].map((id) => [id, { from: { node: id, output: "colour" }, to: { node: "s", input: "colour" } }])),
	};
	const list = connections(document, { swirl, colour }, ["s"]).find((l) => l.input === "colour");
	assert.equal(list.kind, "colour");
	const results = evaluate(document, { swirl, colour });
	assert.deepEqual(list.edges.map(({ from }) => results[from.node].outputs[from.output]), ["#ff0000", "#0000ff"]);
});

test("a collecting input lists its edges in order, and reordering them changes the order it gathers", async () => {
	const { connections } = await import("../core/inspector.js");
	const { reorderEdges } = await import("../core/edits.js");
	const { orderedEdges } = await import("../core/edge-order.js");
	const circle = await import("../components/circle/circle.js");
	const frame = await import("../components/frame/frame.js");
	const components = { circle, frame };
	const edge = (from) => ({ from: { node: from, output: "marks" }, to: { node: "f", input: "marks" } });
	const document = {
		nodes: { a: { component: "circle", data: {} }, b: { component: "circle", data: {} }, f: { component: "frame", data: {} } },
		edges: { e1: edge("a"), e2: edge("b") },
	};
	const [list] = connections(document, components, ["f"]);
	assert.equal(list.kind, "marks");
	assert.deepEqual(list.edges.map((e) => e.id), ["e1", "e2"]);
	const { operations } = reorderEdges(document, ["e2", "e1"]);
	const reordered = applyTransaction(document, { operations });
	assert.deepEqual(orderedEdges(reordered.edges).map(([id]) => id), ["e2", "e1"]);
	assert.deepEqual(connections(reordered, components, ["f"])[0].edges.map((e) => e.id), ["e2", "e1"]);
});

test("fields are sectioned by group: ungrouped first, then each group in first-seen order, merged across components", async () => {
	const { groups } = await import("../core/inspector.js");
	const a = { schema: { x: { kind: "number", group: "transform" }, label: { kind: "string" }, fill: { kind: "colour", group: "style" }, y: { kind: "number", group: "transform" } } };
	const b = { schema: { width: { kind: "number", group: "transform" }, note: { kind: "string" } } };
	const document = { nodes: { a: { component: "a", data: {} }, b: { component: "b", data: {} } }, edges: {} };

	const entries = inspect(document, { a, b }, ["a", "b"]);
	assert.equal(entries.find((entry) => entry.name === "label").group, null);
	assert.deepEqual(
		groups(entries).map(({ group, entries }) => [group, entries.map((entry) => entry.name)]),
		[
			[null, ["label", "note"]],
			["transform", ["x", "y", "width"]],
			["style", ["fill"]],
		]
	);
});

test("with no ungrouped fields there is no headerless section", async () => {
	const { groups } = await import("../core/inspector.js");
	const a = { schema: { x: { kind: "number", group: "transform" } } };
	const entries = inspect({ nodes: { a: { component: "a", data: {} } }, edges: {} }, { a }, ["a"]);
	assert.deepEqual(groups(entries).map((section) => section.group), ["transform"]);
});

test("a Reference's row shows its source as a chip like a drawn edge's, marked as a reference", () => {
	const document = sketch();
	document.edges.e.reference = true;
	const x = inspectNodes(document, ["c"]).find((entry) => entry.name === "x");

	assert.deepEqual(x.rows, [{ value: 42, nodes: ["c"], wired: true, source: "@n.value", reference: true, edges: ["e"] }]);
});

test("removing the edge behind a chip brings the field's own value back, as one transaction", () => {
	const document = sketch();
	const [row] = inspectNodes(document, ["c"]).find((entry) => entry.name === "x").rows;
	const after = applyTransaction(document, removeEdges(document, row.edges));
	const x = inspectNodes(after, ["c"]).find((entry) => entry.name === "x");

	assert.deepEqual(x.rows.map((row) => [row.wired, row.value]), [[false, 100]]);
});

test("toggling a row's edges turns a drawn edge into a Reference and back, changing nothing else", () => {
	const document = sketch();
	document.edges.e.muted = false;
	const toRef = setReference(document, ["e"], true);
	const referenced = applyTransaction(document, toRef);
	assert.deepEqual(referenced.edges.e, { from: { node: "n", output: "value" }, to: { node: "c", input: "x" }, muted: false, reference: true });

	const back = applyTransaction(referenced, setReference(referenced, ["e"], false));
	assert.deepEqual(back.edges.e, document.edges.e);
});

test("nodes sharing a value but fed from different sources get separate rows; same source shares one", () => {
	const document = sketch();
	document.nodes.n2 = { component: "number", x: 0, y: 0, data: { value: 42 } };
	document.nodes.d = { component: "circle", x: 0, y: 0, data: {} };
	document.nodes.f = { component: "circle", x: 0, y: 0, data: {} };
	document.edges.e2 = { from: { node: "n2", output: "value" }, to: { node: "d", input: "x" } };
	document.edges.e3 = { from: { node: "n", output: "value" }, to: { node: "f", input: "x" }, reference: true };
	const x = inspectNodes(document, ["c", "d", "f"]).find((entry) => entry.name === "x");

	assert.deepEqual(x.rows.map((row) => [row.source, row.reference, row.nodes]), [["@n.value", false, ["c"]], ["@n2.value", false, ["d"]], ["@n.value", true, ["f"]]]);
});

// A Frame with two circles' marks wired in (one a Reference).
const framed = () => ({
	nodes: { a: { component: "circle", data: {} }, b: { component: "circle", data: {} }, f: { component: "frame", data: {} } },
	edges: {
		e1: { from: { node: "a", output: "marks" }, to: { node: "f", input: "marks" } },
		e2: { from: { node: "b", output: "marks" }, to: { node: "f", input: "marks" }, reference: true },
	},
	variables: {},
	functions: {},
});

test("a Frame's marks input lists each incoming edge as a source, in order, even a single one", async () => {
	const { connections } = await import("../core/inspector.js");
	const frame = await import("../components/frame/frame.js");
	const all = { circle, frame };
	const marks = connections(framed(), all, ["f"]).find((list) => list.input === "marks");
	assert.deepEqual(marks.edges.map((e) => [e.id, e.source, e.reference]), [["e1", "@a.marks", false], ["e2", "@b.marks", true]]);
	assert.equal(marks.collect, true);

	const single = framed();
	delete single.edges.e2;
	assert.deepEqual(connections(single, all, ["f"]).find((list) => list.input === "marks").edges.map((e) => e.id), ["e1"]);
});

test("inputs without a field are listed even when nothing feeds them, so the empty row has a home", async () => {
	const { connections } = await import("../core/inspector.js");
	const frame = await import("../components/frame/frame.js");
	const lists = connections({ nodes: { f: { component: "frame", data: {} } }, edges: {} }, { frame }, ["f"]);
	assert.deepEqual(lists.map((list) => [list.input, list.kind, list.collect, list.edges]), [["marks", "marks", true, []]]);
});

test("an input with a field is left to its field row", async () => {
	const { connections } = await import("../core/inspector.js");
	assert.deepEqual(connections(sketch(), components, ["c"]), [], "circle's x has a field and one edge");
});

test("a non-collecting input without a field lists only the edge evaluation honours", async () => {
	const { connections } = await import("../core/inspector.js");
	const keyframes = await import("../components/keyframes/keyframes.js");
	const edge = (from) => ({ from: { node: from, output: "value" }, to: { node: "k", input: "time" } });
	const document = {
		nodes: { k: { component: "keyframes", data: {} }, a: { component: "number", data: {} }, b: { component: "number", data: {} } },
		edges: { ea: edge("a"), eb: edge("b") },
	};
	const list = connections(document, { keyframes, number }, ["k"]).find((l) => l.input === "time");
	assert.equal(list.collect, false);
	assert.equal(list.kind, "number");
	assert.deepEqual(list.edges.map((e) => e.id), ["eb"]);
});

test("a Reference to a node's marks brings its Handle into the Frame, like a drawn edge", async () => {
	const frame = await import("../components/frame/frame.js");
	const { framePlacements } = await import("../core/handles.js");
	const document = {
		nodes: { c: { component: "circle", data: {} }, f: { component: "frame", data: {} } },
		edges: { h: { from: { node: "c", output: "marks" }, to: { node: "f", input: "marks" }, reference: true } },
		variables: {},
		functions: {},
	};
	const { f } = evaluate(document, { circle, frame }, { time: 0 });
	assert.deepEqual(framePlacements(f).map((entry) => entry.node), ["c"]);
});

test("a Reference to a missing node keeps its row in a collecting input, with its reason", async () => {
	const { connections } = await import("../core/inspector.js");
	const frame = await import("../components/frame/frame.js");
	const document = framed();
	document.edges.e2.from.node = "gone";
	const results = evaluate(document, { circle, frame }, { time: 0 });
	const marks = connections(document, { circle, frame }, ["f"], results).find((list) => list.input === "marks");
	assert.deepEqual(marks.edges.map((e) => [e.id, e.source, e.broken]), [["e1", "@a.marks", undefined], ["e2", "@gone.marks", "missing"]]);
});

// ---- While a text node is edited its style rows show the editor's selection (ticket 08).
import { withSelectionStyles } from "../core/text-editing-state.js";

test("withSelectionStyles replaces the edited node's style rows with the selection's distinct values", () => {
	const entries = [
		{ name: "fontSize", kind: "number", rows: [{ value: 12, nodes: ["t"], wired: false }] },
		{ name: "fill", kind: "colour", rows: [{ value: "black", nodes: ["t"], wired: true, source: "@c.out" }] },
		{ name: "x", kind: "number", rows: [{ value: 1, nodes: ["t"], wired: false }] },
	];
	const editing = { node: "t", selectionStyles: { fontSize: [20, undefined, 12, 30], fill: ["red"] } };
	const [size, fill, x] = withSelectionStyles(entries, editing);
	assert.deepEqual(size.rows.map((row) => row.value), [20, 12, 30], "undefined shows the node's own 12, and equal values share a row");
	assert.ok(size.rows.every((row) => row.selection && row.base === 12 && row.nodes.join() === "t"));
	assert.equal(fill, entries[1], "a wired field keeps its row");
	assert.equal(x, entries[2], "non-style fields are untouched");
	assert.equal(withSelectionStyles(entries, null), entries);
});

test("withSelectionStyles leaves other selected nodes' rows alone", () => {
	const entries = [{ name: "fontSize", kind: "number", rows: [{ value: 12, nodes: ["t", "u"], wired: false }, { value: 8, nodes: ["v"], wired: false }] }];
	const [size] = withSelectionStyles(entries, { node: "t", selectionStyles: { fontSize: [20] } });
	assert.deepEqual(size.rows.map((row) => [row.value, row.nodes.join()]), [[20, "t"], [12, "u"], [8, "v"]]);
});
