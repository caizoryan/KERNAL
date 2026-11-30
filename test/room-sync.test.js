// Two Document rooms (a "local" and a "cloud" one) over Automerge copies, edited apart then synced
// through their peer sessions: they converge, and each room's Viewers get the merge as one Transaction.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocumentRoom } from "../room/document-room.js";
import { createAutomergeStorage, createMemoryPersistence } from "../worker/automerge-storage.js";
import { createOptimisticDocument } from "../core/optimistic-document.js";

const node = (x = 0) => ({ component: "number", x, y: 0, data: {} });
const add = (id, x) => ({ name: "add node", author: "t", operations: [{ type: "insert", path: ["nodes", id], value: node(x) }] });
const set = (path, value) => ({ type: "set", path, value });

function side(persistence = createMemoryPersistence()) {
	const storage = createAutomergeStorage(persistence);
	const sent = [];
	const room = createDocumentRoom({ storage, send: (connection, message) => sent.push({ connection, ...message }) });
	return { storage, room, sent, persistence };
}

// Runs the sync protocol between two rooms until neither has anything more to say.
async function sync(a, b) {
	const [peerA, peerB] = [a.room.peer(), b.room.peer()];
	for (let round = 0; round < 20; round++) {
		const fromA = await peerA.generate();
		if (fromA) await peerB.receive(fromA);
		const fromB = await peerB.generate();
		if (fromB) await peerA.receive(fromB);
		if (!fromA && !fromB) return;
	}
	throw new Error("sync did not settle");
}

// Two rooms holding the same Document: the cloud's copy comes from the local one by syncing.
async function pair() {
	const local = side();
	await local.storage.create();
	await local.room.apply(add("shared", 1));
	const cloud = side();
	await sync(local, cloud);
	return { local, cloud };
}

const transactions = (sent, from = 0) => sent.slice(from).filter((message) => message.type === "transaction").map((message) => message.entry);

test("two rooms edited apart, then synced, hold equal Documents and equal Logs", async () => {
	const { local, cloud } = await pair();
	await local.room.apply(add("a", 10));
	await local.room.apply({ name: "move", author: "t", operations: [set(["nodes", "shared", "x"], 5)] });
	await cloud.room.apply(add("b", 20));
	await cloud.room.apply({ name: "move", author: "u", operations: [set(["nodes", "shared", "y"], 7)] });

	await sync(local, cloud);

	const [documentL, documentC] = [await local.room.read(), await cloud.room.read()];
	assert.deepEqual(documentL, documentC);
	assert.deepEqual(Object.keys(documentL.nodes).sort(), ["a", "b", "shared"]);
	assert.deepEqual([documentL.nodes.shared.x, documentL.nodes.shared.y], [5, 7]);
	assert.deepEqual(await local.room.log(), await cloud.room.log());
	assert.equal((await local.room.log()).length, 5);
});

test("a merge reaches each room's Viewers as one Transaction of the difference, named for the merge", async () => {
	const { local, cloud } = await pair();
	await local.room.connect("tab-l", { viewer: "l" });
	await cloud.room.connect("tab-c", { viewer: "c" });
	await local.room.apply(add("a", 10));
	await local.room.apply(add("a2", 11));
	await cloud.room.apply(add("b", 20));
	const [before, beforeC] = [local.sent.length, cloud.sent.length];

	await sync(local, cloud);

	const [l, c] = [transactions(local.sent, before), transactions(cloud.sent, beforeC)];
	assert.equal(l.length, 1);
	assert.equal(c.length, 1);
	assert.equal(l[0].name, "merge");
	assert.equal(l[0].position, 4);
	await local.room.connect("new-tab", { viewer: "after-merge" });
	assert.equal(local.sent.find((m) => m.connection === "new-tab" && m.type === "document").position, 4);
	assert.deepEqual(l[0].operations.map((operation) => operation.path), [["nodes", "b"]]);
	assert.deepEqual(c[0].operations.map((operation) => operation.path).sort(), [["nodes", "a"], ["nodes", "a2"]]);
});

test("a tab's pending Transactions survive a merge", async () => {
	const { local, cloud } = await pair();
	await local.room.connect("tab", { viewer: "l" });
	const model = createOptimisticDocument();
	model.confirm(local.sent.find((message) => message.type === "document").document);
	const mine = { id: "mine", name: "add node", author: "t", operations: [{ type: "insert", path: ["nodes", "pending"], value: node() }] };
	model.add(mine);

	await cloud.room.apply(add("b", 20));
	await sync(local, cloud);
	const { own } = model.receive(transactions(local.sent).at(-1));

	assert.equal(own, false);
	assert.ok(model.shown().nodes.pending, "the pending node is still shown");
	assert.ok(model.shown().nodes.b, "and the merged node arrived");
	assert.equal(model.receive(await local.room.apply(mine)).own, true);
});

test("an edit to a node the other side removed is left out, and the rest of the merge applies", async () => {
	const { local, cloud } = await pair();
	await local.room.apply({ name: "delete", author: "t", operations: [{ type: "remove", path: ["nodes", "shared"] }] });
	await cloud.room.apply({ name: "move", author: "u", operations: [set(["nodes", "shared", "x"], 99)] });
	await cloud.room.apply(add("kept", 3));
	await local.room.connect("tab", { viewer: "l" });
	const from = local.sent.length;

	await sync(local, cloud);

	for (const room of [local.room, cloud.room]) {
		const document = await room.read();
		assert.equal(document.nodes.shared, undefined);
		assert.ok(document.nodes.kept);
	}
	const entries = transactions(local.sent, from);
	assert.equal(entries.length, 1);
	assert.deepEqual(entries[0].operations.map((operation) => operation.path), [["nodes", "kept"]]);
});

test("syncing rooms that already agree sends Viewers nothing", async () => {
	const { local, cloud } = await pair();
	await local.room.connect("tab", { viewer: "l" });
	const from = local.sent.length;
	await sync(local, cloud);
	assert.equal(transactions(local.sent, from).length, 0);
});

test("a merged Document is saved: a restarted room has it", async () => {
	const { local, cloud } = await pair();
	await cloud.room.apply(add("b", 20));
	await sync(local, cloud);
	const again = side(local.persistence);
	assert.ok((await again.room.read()).nodes.b);
	assert.equal((await again.room.log()).length, 2);
});

test("after a merge, a room still edits, undoes and syncs again", async () => {
	const { local, cloud } = await pair();
	await cloud.room.apply(add("b", 20));
	await sync(local, cloud);
	await local.room.apply(add("c", 1));
	await local.room.undo("t");
	await sync(local, cloud);
	assert.deepEqual(await local.room.read(), await cloud.room.read());
	assert.equal((await cloud.room.read()).nodes.c, undefined);
});
