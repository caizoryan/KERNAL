import test from "node:test";
import assert from "node:assert/strict";
import { editGesture } from "../core/edit-gesture.js";

// A fake channel: `doc` is what the gesture reads, and previews/commits are recorded.
const harness = (initial) => {
	const state = { doc: initial, previews: [], commits: [] };
	const gesture = editGesture({
		document: () => state.doc,
		preview: (operations) => state.previews.push(operations),
		transact: (name, operations) => state.commits.push({ name, operations }),
	});
	return { state, gesture };
};
const sketch = () => ({ nodes: { a: { data: { x: 1 } }, b: { data: {} }, c: { data: { x: 1 } } } });
const op = (type, node, field, value) => ({ type, path: ["nodes", node, "data", field], value });

test("one node: set for a stored field, insert for another; live previews, release commits one named Transaction", () => {
	const { state, gesture } = harness(sketch());
	const edit = gesture.node("a");
	edit({ x: 2, y: 3 }, true);
	edit({ x: 4, y: 5 }, true);
	assert.deepEqual(state.previews[1], [op("set", "a", "x", 4), op("insert", "a", "y", 5)]);
	assert.equal(state.commits.length, 0);
	edit({ x: 6, y: 7 });
	assert.deepEqual(state.commits, [{ name: "set x and y", operations: [op("set", "a", "x", 6), op("insert", "a", "y", 7)] }]);
});

test("set or insert is decided from the Document before the gesture's own previews", () => {
	const { state, gesture } = harness(sketch());
	const edit = gesture.node("a");
	edit({ y: 1 }, true);
	// the preview now shows y on the node, but the gesture already decided
	state.doc = { nodes: { ...state.doc.nodes, a: { data: { x: 1, y: 1 } } } };
	edit({ y: 2 });
	assert.equal(state.commits[0].operations[0].type, "insert");
});

test("the decision is forgotten when the gesture ends", () => {
	const { state, gesture } = harness(sketch());
	const edit = gesture.node("a");
	edit({ y: 1 });
	state.doc = { nodes: { ...state.doc.nodes, a: { data: { x: 1, y: 1 } } } };
	edit({ y: 2 });
	assert.deepEqual(state.commits.map((c) => c.operations[0].type), ["insert", "set"]);
});

test("a single field takes the name set <field>, and a caller's name wins", () => {
	const { state, gesture } = harness(sketch());
	gesture.node("a").field("x", 9);
	gesture.node("a")({ x: 3 }, false, [], "swapped");
	assert.deepEqual(state.commits.map((c) => c.name), ["set x", "swapped"]);
});

test("extra Operations join the same Transaction and its previews", () => {
	const { state, gesture } = harness(sketch());
	const extra = [{ type: "set", path: ["edges", "e", "from", "output"], value: "z" }];
	const edit = gesture.node("a");
	edit({ x: 2 }, true, extra);
	edit({ x: 2 }, false, extra);
	assert.deepEqual(state.previews[0], [op("set", "a", "x", 2), ...extra]);
	assert.deepEqual(state.commits[0].operations, [op("set", "a", "x", 2), ...extra]);
});

test("many nodes: one preview, one Transaction, move <node> or move <n> nodes, or the caller's name", () => {
	const { state, gesture } = harness(sketch());
	const move = gesture.nodes();
	move({ a: { x: 5, y: 1 }, b: { x: 6 } }, true);
	assert.deepEqual(state.previews[0], [op("set", "a", "x", 5), op("insert", "a", "y", 1), op("insert", "b", "x", 6)]);
	move({ a: { x: 7, y: 1 }, b: { x: 8 } });
	assert.equal(state.commits.length, 1);
	assert.equal(state.commits[0].name, "move 2 nodes");
	gesture.nodes()({ a: { x: 1 } });
	gesture.nodes("nudge")({ a: { x: 1 }, b: { x: 1 } });
	assert.deepEqual(state.commits.slice(1).map((c) => c.name), ["move a", "nudge"]);
});

test("a node that left the Document is skipped", () => {
	const { state, gesture } = harness(sketch());
	gesture.nodes()({ a: { x: 1 }, gone: { x: 1 } });
	assert.equal(state.commits[0].operations.length, 1);
});

test("a gesture that changed nothing clears the preview and commits nothing", () => {
	const { state, gesture } = harness(sketch());
	gesture.nodes()({}, false);
	gesture.node("a")({});
	assert.deepEqual(state.commits, []);
	assert.deepEqual(state.previews, [null, null]);
});

test("row edit: every listed node, one Transaction named set <field>, judged from the Document at the gesture's start", () => {
	const { state, gesture } = harness(sketch());
	const row = gesture.row("x");
	row(["a", "b", "c"], 2, true);
	// previews change the Document; b now holds x
	state.doc = { nodes: { a: { data: { x: 2 } }, b: { data: { x: 2 } }, c: { data: { x: 2 } } } };
	row(["a", "b", "c"], 3);
	assert.equal(state.commits.length, 1);
	assert.equal(state.commits[0].name, "set x");
	assert.deepEqual(state.commits[0].operations, [op("set", "a", "x", 3), op("insert", "b", "x", 3), op("set", "c", "x", 3)]);
});

test("row edit with no nodes in the Document clears the preview and commits nothing", () => {
	const { state, gesture } = harness(sketch());
	gesture.row("x")(["gone"], 1);
	assert.deepEqual(state.commits, []);
	assert.deepEqual(state.previews, [null]);
});

test("cancel clears the preview, commits nothing, and forgets the gesture's decisions", () => {
	const { state, gesture } = harness(sketch());
	const edit = gesture.node("a");
	edit({ y: 1 }, true);
	edit.cancel();
	assert.equal(state.previews.at(-1), null);
	assert.equal(state.commits.length, 0);
	// the next gesture decides afresh from the Document
	state.doc = { nodes: { ...state.doc.nodes, a: { data: { x: 1, y: 1 } } } };
	edit({ y: 2 });
	assert.equal(state.commits[0].operations[0].type, "set");
});
