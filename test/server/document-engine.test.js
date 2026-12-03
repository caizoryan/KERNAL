import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocumentEngine } from "../../server/document-engine.js";
import { set, insert, remove } from "../../engine/operations.js";

const node = (x, y) => ({ component: "t/num", x, y, data: {} });
const seed = { nodes: { a: node(1, 2), b: node(5, 6) }, edges: {} };
const move = (node, field, value) => ({ name: `move ${node}`, operations: [set(["nodes", node, field], value)] });

test("a Transaction commits as one Automerge change carrying the Log entry", () => {
	const engine = createDocumentEngine({ initial: seed });
	const entry = engine.commit({ name: "add c", operations: [insert(["nodes", "c"], node(0, 0)), set(["nodes", "a", "x"], 9)] }, "ann");
	assert.equal(entry.name, "add c");
	assert.equal(entry.author, "ann");
	assert.deepEqual(entry.inverse, [{ type: "set", path: ["nodes", "a", "x"], value: 1 }, { type: "remove", path: ["nodes", "c"] }]);
	assert.deepEqual(engine.document().nodes.c, node(0, 0));
	assert.equal(engine.document().nodes.a.x, 9);
	assert.equal(engine.log().length, 1);
});

test("a Transaction that does not apply leaves the Document and the Log as they were", () => {
	const engine = createDocumentEngine({ initial: seed });
	engine.commit(move("a", "x", 2), "ann");
	assert.throws(() => engine.commit({ name: "bad", operations: [set(["nodes", "a", "x"], 3), remove(["nodes", "zzz"])] }, "ann"), /nothing at/);
	assert.throws(() => engine.commit({ name: "", operations: [] }, "ann"), /name/);
	assert.throws(() => engine.commit({ name: "x", operations: [{ type: "boom", path: ["nodes", "a"] }] }, "ann"), /operation/);
	assert.equal(engine.document().nodes.a.x, 2);
	assert.equal(engine.log().length, 1);
	engine.commit(move("a", "x", 4), "ann"); // and it keeps working
	assert.equal(engine.document().nodes.a.x, 4);
});

test("a Transaction with no operations still takes a place in the Log", () => {
	const engine = createDocumentEngine({ initial: seed });
	engine.commit({ name: "nothing", operations: [] }, "ann");
	assert.equal(engine.log().length, 1);
});

test("saved bytes and incremental changes reload to the same Document and Log", () => {
	const engine = createDocumentEngine({ initial: seed });
	const base = engine.save();
	assert.equal(engine.unsaved(), null); // a new Document starts out saved
	const flush = () => {
		const bytes = engine.unsaved();
		engine.markSaved();
		return bytes;
	};
	engine.commit(move("a", "x", 7), "ann");
	const first = flush();
	engine.commit(move("b", "y", 8), "bob");
	const second = flush();
	assert.equal(engine.unsaved(), null);
	const loaded = createDocumentEngine({ base, changes: [first, second] });
	assert.deepEqual(loaded.document(), engine.document());
	assert.deepEqual(loaded.log(), engine.log());
	assert.deepEqual(createDocumentEngine({ base: engine.save() }).log(), engine.log());
});

test("undo reverts an Account's latest Transaction and can be repeated", () => {
	const engine = createDocumentEngine({ initial: seed });
	engine.commit(move("a", "x", 7), "ann");
	engine.commit(move("a", "x", 8), "ann");
	const entry = engine.undo("ann");
	assert.equal(entry.name, "undo move a");
	assert.equal(entry.undoes, 2);
	assert.equal(engine.document().nodes.a.x, 7);
	engine.undo("ann");
	assert.equal(engine.document().nodes.a.x, 1);
	assert.throws(() => engine.undo("ann"), /nothing to undo/);
});

test("undo keeps fields another Account changed later, and reverts the rest", () => {
	const engine = createDocumentEngine({ initial: seed });
	engine.commit({ name: "move a", operations: [set(["nodes", "a", "x"], 10), set(["nodes", "a", "y"], 20)] }, "ann");
	engine.commit(move("a", "x", 99), "bob"); // bob changes a field ann changed
	engine.commit(move("b", "x", 50), "bob");
	engine.undo("ann");
	assert.deepEqual(engine.document().nodes.a, { ...node(99, 2) }); // x stays bob's, y goes back
	assert.equal(engine.document().nodes.b.x, 50);
	engine.undo("bob"); // bob's latest is untouched by ann's undo
	assert.equal(engine.document().nodes.b.x, 5);
});

test("undo of one Account does not touch edits to different fields by another", () => {
	const engine = createDocumentEngine({ initial: seed });
	engine.commit(move("a", "x", 10), "ann");
	engine.commit(move("b", "x", 50), "bob");
	engine.undo("ann");
	assert.deepEqual(engine.document().nodes, { a: node(1, 2), b: node(50, 6) });
});

test("undo leaves out what no longer exists, and reverses a rename", () => {
	const engine = createDocumentEngine({ initial: seed });
	engine.commit({ name: "rename a", operations: [insert(["nodes", "z"], node(1, 2)), remove(["nodes", "a"])], rename: { from: "a", to: "z" } }, "ann");
	engine.commit({ name: "delete z", operations: [remove(["nodes", "z"])] }, "bob");
	const entry = engine.undo("ann"); // z is gone, and bob's later change covers it
	assert.deepEqual(entry.rename, { from: "z", to: "a" });
	assert.deepEqual(engine.document().nodes.z, undefined);
	assert.deepEqual(engine.document().nodes.a, node(1, 2));
});

test("A sets x and y, B sets y, A undoes: x goes back and y stays B's", () => {
	const engine = createDocumentEngine({ initial: seed });
	engine.commit({ name: "move a", operations: [set(["nodes", "a", "x"], 10), set(["nodes", "a", "y"], 20)] }, "A");
	engine.commit(move("a", "y", 30), "B");
	engine.undo("A");
	assert.deepEqual(engine.document().nodes.a, node(1, 30));
});

test("a failed save leaves the changes unsaved, to be saved with the next", () => {
	const engine = createDocumentEngine({ initial: seed });
	const base = engine.save();
	engine.commit(move("a", "x", 7), "ann");
	assert.notEqual(engine.unsaved(), null); // not marked: the write failed
	engine.commit(move("a", "x", 8), "ann");
	const loaded = createDocumentEngine({ base, changes: [engine.unsaved()] });
	assert.equal(loaded.document().nodes.a.x, 8);
});

test("Transactions that would break the shape of the Document are refused", () => {
	const engine = createDocumentEngine({ initial: seed });
	const refuse = (operations, message) => assert.throws(() => engine.commit({ name: "bad", operations }, "ann"), message);
	refuse([insert(["zzz"], 1)], /must go into/);
	refuse([insert(["zzz", "k"], 1)], /must go into/);
	refuse([insert(["edges", {}], 1)], /names and indexes/);
	refuse([insert(["nodes", "c"], { x: 0 })], /a node needs/);
	refuse([insert(["nodes", "c"], { component: "bare", data: {} })], /a node needs/);
	refuse([insert(["edges", "e"], { from: { node: "a" }, to: { node: "b", input: "v" } })], /an edge needs/);
	refuse([set(["nodes", "a", "data"], 5)], /a node needs/);
	assert.throws(() => engine.commit({ name: "r", operations: [], rename: { from: "a" } }, "ann"), /rename/);
	engine.commit({ name: "wire", operations: [insert(["edges", "e"], { from: { expression: "1" }, to: { node: "b", input: "v" } })] }, "ann");
	assert.deepEqual(Object.keys(engine.document()).sort(), ["edges", "nodes"]);
});

test("redo puts back an Account's latest undo, can itself be undone, and a fresh Transaction clears it", () => {
	const engine = createDocumentEngine({ initial: seed });
	engine.commit(move("a", "x", 10), "ann");
	engine.commit(move("a", "x", 20), "ann");
	engine.undo("ann");
	engine.undo("ann");
	assert.throws(() => engine.redo("bob"), /nothing to redo/); // redo is per Account
	const entry = engine.redo("ann");
	assert.equal(entry.name, "move a");
	assert.equal(engine.document().nodes.a.x, 10);
	engine.redo("ann");
	assert.equal(engine.document().nodes.a.x, 20);
	assert.throws(() => engine.redo("ann"), /nothing to redo/);
	engine.undo("ann"); // the redo is undoable
	assert.equal(engine.document().nodes.a.x, 10);
	const reloaded = createDocumentEngine({ base: engine.save() }); // the stacks are rebuilt from the bytes alone
	reloaded.redo("ann");
	assert.equal(reloaded.document().nodes.a.x, 20);
	engine.commit(move("b", "y", 1), "ann");
	assert.throws(() => engine.redo("ann"), /nothing to redo/);
});
