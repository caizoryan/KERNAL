// Undo and redo per Account (ticket 09, ADR 0021), over the room with Automerge storage.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocumentRoom } from "../room/document-room.js";
import { createAutomergeStorage, createMemoryPersistence } from "../worker/automerge-storage.js";

const node = (x = 0, y = 0) => ({ component: "number", x, y, data: {} });
const add = (id, author) => ({ name: "add node", author, operations: [{ type: "insert", path: ["nodes", id], value: node() }] });
const set = (id, field, value, author) => ({ name: `set ${field}`, author, operations: [{ type: "set", path: ["nodes", id, field], value }] });

async function side() {
	const storage = createAutomergeStorage(createMemoryPersistence());
	const room = createDocumentRoom({ storage, send() {}, accounts: true });
	return { room, storage };
}
async function one() {
	const s = await side();
	await s.storage.create();
	return s;
}
async function sync(a, b) {
	const [pa, pb] = [a.room.peer(), b.room.peer()];
	for (let i = 0; i < 20; i++) {
		const x = await pa.generate();
		if (x) await pb.receive(x);
		const y = await pb.generate();
		if (y) await pa.receive(y);
		if (!x && !y) return;
	}
}
const nodes = async (room) => (await room.read()).nodes;

test("each Account's undo reverts only its own latest Transaction", async () => {
	const { room } = await one();
	await room.apply(add("n", "ana"));
	await room.apply(set("n", "x", 1, "ana"));
	await room.apply(set("n", "y", 2, "ben"));
	await room.apply(set("n", "x", 3, "ana"));
	await room.undo("ben");
	assert.deepEqual([(await nodes(room)).n.x, (await nodes(room)).n.y], [3, 0]);
	await room.undo("ana"); // ana's latest is x=3 (ben's undo does not count as hers)
	assert.deepEqual([(await nodes(room)).n.x, (await nodes(room)).n.y], [1, 0]);
	await assert.rejects(room.undo("ben"), /nothing to undo/);
});

test("a tab and an agent of one Account share one undo order", async () => {
	const { room } = await one();
	await room.apply(add("n", "ana")); // authored as the Account's username, whichever client sent it
	await room.apply(set("n", "x", 1, "ana"));
	await room.apply(set("n", "y", 2, "ana"));
	await room.undo("ana"); // as if from the agent tool
	await room.receive("tab", { type: "undo", author: "ana" }); // as if from the tab
	const n = (await nodes(room)).n;
	assert.deepEqual([n.x, n.y], [0, 0]);
});

test("undo keeps a field another Account changed since, and reverts the rest", async () => {
	const { room } = await one();
	await room.apply(add("n", "ana"));
	await room.apply({ name: "move", author: "ana", operations: [
		{ type: "set", path: ["nodes", "n", "x"], value: 5 },
		{ type: "set", path: ["nodes", "n", "y"], value: 6 },
	] });
	await room.apply(set("n", "x", 99, "ben"));
	await room.undo("ana");
	const n = (await nodes(room)).n;
	assert.deepEqual([n.x, n.y], [99, 0]);
	await room.redo("ana"); // redo leaves ben's field alone too
	assert.deepEqual([(await nodes(room)).n.x, (await nodes(room)).n.y], [99, 6]);
});

test("undo does not remove a node whose field another Account changed", async () => {
	const { room } = await one();
	await room.apply(add("n", "ana"));
	await room.apply(set("n", "x", 4, "ben"));
	await room.undo("ana");
	assert.equal((await nodes(room)).n.x, 4);
});

test("after a merge, undo takes back the Account's most recent change by time", async () => {
	const a = await one();
	await a.room.apply(add("n", "ana"));
	const b = await side();
	await sync(a, b);
	await a.room.apply(set("n", "x", 1, "ana"));
	await new Promise((resolve) => setTimeout(resolve, 2100));
	await b.room.apply(set("n", "y", 2, "ana")); // later by time, on the other copy
	await sync(a, b);
	await a.room.undo("ana");
	const n = (await nodes(a.room)).n;
	assert.deepEqual([n.x, n.y], [1, 0]);
});

test("redo re-applies what was undone, and a new change ends the redo", async () => {
	const { room } = await one();
	await room.apply(add("n", "ana"));
	await room.apply(set("n", "x", 7, "ana"));
	await room.undo("ana");
	assert.equal((await nodes(room)).n.x, 0);
	await room.redo("ana");
	assert.equal((await nodes(room)).n.x, 7);
	await room.undo("ana");
	await room.apply(set("n", "y", 1, "ana"));
	await assert.rejects(room.redo("ana"), /nothing to redo/);
});
