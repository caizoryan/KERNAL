import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyTransaction, applyWithInverse } from "./support/frozen-operations.js";
import { renameNode } from "../core/edits.js";
import { renameInView } from "../core/view-state.js";
import { createViewStates } from "../server/view-states.js";
import { createDocumentService } from "../server/document-service.js";

// number a → circle b → frame c, a lone number d, a tie on bc, a cluster of a and b, and a Reference d → b.
const sketch = () => ({
	nodes: {
		a: { component: "number", x: 0, y: 0, data: { value: 5 } },
		b: { component: "circle", x: 200, y: 0, data: {} },
		c: { component: "frame", x: 400, y: 0, data: {} },
		d: { component: "number", x: 0, y: 200, data: {} },
	},
	edges: {
		ab: { from: { node: "a", output: "value" }, to: { node: "b", input: "radius" } },
		bc: { from: { node: "b", output: "marks" }, to: { node: "c", input: "marks" }, ties: ["t1"] },
		db: { from: { node: "d", output: "value" }, to: { node: "b", input: "x" }, reference: true },
	},
	ties: { t1: { x: 300, y: 10 } },
	clusters: { k1: { label: "Group", nodes: ["a", "b"] } },
	variables: {},
	functions: {},
});

test("renaming a node rewrites its key, both ends of its edges, and its cluster, keeping everything else", () => {
	const transaction = renameNode(sketch(), "b", "disc");
	const after = applyTransaction(sketch(), transaction);

	assert.equal(transaction.name, "rename node");
	assert.deepEqual(Object.keys(after.nodes), ["a", "disc", "c", "d"]);
	assert.deepEqual(after.nodes.disc, sketch().nodes.b);
	assert.deepEqual(after.edges.ab, { from: { node: "a", output: "value" }, to: { node: "disc", input: "radius" } });
	assert.deepEqual(after.edges.bc, { from: { node: "disc", output: "marks" }, to: { node: "c", input: "marks" }, ties: ["t1"] });
	assert.deepEqual(after.edges.db.to, { node: "disc", input: "x" });
	assert.equal(after.edges.db.reference, true);
	assert.deepEqual(after.ties, sketch().ties);
	assert.deepEqual(after.clusters.k1.nodes, ["a", "disc"]);
});

test("a Reference that named a node not there yet points at it once a node is renamed to that name", () => {
	const document = sketch();
	document.edges.ref = { from: { node: "later", output: "value" }, to: { node: "c", input: "x" }, reference: true };
	const after = applyTransaction(document, renameNode(document, "d", "later"));

	assert.deepEqual(after.edges.ref.from, { node: "later", output: "value" });
	assert.ok("later" in after.nodes);
});

test("one undo puts the old name and every edge back", () => {
	const transaction = renameNode(sketch(), "b", "disc");
	const { document, inverse } = applyWithInverse(sketch(), transaction.operations);
	const undone = applyTransaction(document, { operations: inverse });

	assert.deepEqual(undone, sketch());
	assert.deepEqual(Object.keys(undone.nodes), ["a", "b", "c", "d"]);
});

test("a name that is taken, empty or contains a dot is refused with a reason; an unchanged name does nothing", () => {
	assert.throws(() => renameNode(sketch(), "b", "c"), /taken/);
	assert.throws(() => renameNode(sketch(), "b", ""), /empty/);
	assert.throws(() => renameNode(sketch(), "b", "   "), /empty/);
	assert.throws(() => renameNode(sketch(), "b", "a.b"), /"\."/);
	assert.throws(() => renameNode(sketch(), "nope", "x"), /no node/);
	assert.deepEqual(renameNode(sketch(), "b", "b").operations, []);
});

test("the transaction says what was renamed, so the server can move each viewer's selection", () => {
	assert.deepEqual(renameNode(sketch(), "b", "disc").rename, { from: "b", to: "disc" });
});

test("a view follows a rename: its selection, pinned nodes and per-node settings", () => {
	const view = { pan: { x: 1, y: 2 }, zoom: 1, selection: { nodes: ["a", "b"], edges: ["ab"], ties: [] }, pinned: { b: { x: 5, y: 5 } }, nodes: { b: { zoom: 2 } } };
	const after = renameInView(view, "b", "disc");

	assert.deepEqual(after.selection.nodes, ["a", "disc"]);
	assert.deepEqual(after.selection.edges, ["ab"]);
	assert.deepEqual(after.pinned, { disc: { x: 5, y: 5 } });
	assert.deepEqual(after.nodes, { disc: { zoom: 2 } });
	assert.equal(after.zoom, 1);
	assert.equal(renameInView({ pan: { x: 0, y: 0 } }, "b", "disc").selection, undefined);
});

test("a renamed Frame stays in the Spotlight", () => {
	assert.equal(renameInView({ spotlight: "c" }, "c", "poster").spotlight, "poster");
	assert.equal(renameInView({ spotlight: "c" }, "b", "disc").spotlight, "c");
	// The Outline's settings name groups, never nodes, so a rename leaves them alone.
	const outline = { groupBy: "component", sortBy: "fields", folded: ["component:c"] };
	assert.deepEqual(renameInView({ spotlight: "c", outline }, "c", "poster").outline, outline);
});

test("the server moves every viewer's view of that Document, and no other", () => {
	const views = createViewStates();
	views.set("sketch", "tab-1", { selection: { nodes: ["b"], edges: [], ties: [] } });
	views.set("sketch", "tab-2", { selection: { nodes: ["a"], edges: [], ties: [] } });
	views.set("other", "tab-1", { selection: { nodes: ["b"], edges: [], ties: [] } });

	views.rename("sketch", "b", "disc");

	assert.deepEqual(views.get("sketch", "tab-1").selection.nodes, ["disc"]);
	assert.deepEqual(views.get("sketch", "tab-2").selection.nodes, ["a"]);
	assert.deepEqual(views.get("other", "tab-1").selection.nodes, ["b"]);
});

test("the Log keeps a rename, and undoing or redoing it carries the rename the other way", async () => {
	const dir = await mkdtemp(join(tmpdir(), "rename-"));
	const service = createDocumentService({ dir, snapshotInterval: 60_000 });
	try {
		await service.create("sketch");
		const node = { component: "number", x: 0, y: 0, data: {} };
		await service.apply("sketch", { name: "add", author: "t", operations: [{ type: "insert", path: ["nodes", "a"], value: node }] });
		const renamed = await service.apply("sketch", { author: "t", ...renameNode(await service.read("sketch"), "a", "z") });
		assert.deepEqual(renamed.rename, { from: "a", to: "z" });
		assert.deepEqual(Object.keys((await service.read("sketch")).nodes), ["z"]);

		assert.deepEqual((await service.undo("sketch", "t")).rename, { from: "z", to: "a" });
		assert.deepEqual(Object.keys((await service.read("sketch")).nodes), ["a"]);
		assert.deepEqual((await service.redo("sketch", "t")).rename, { from: "a", to: "z" });
	} finally {
		service.close();
		await rm(dir, { recursive: true });
	}
});
