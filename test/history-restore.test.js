import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocumentRoom } from "../room/document-room.js";
import { createAutomergeStorage, createMemoryPersistence } from "../worker/automerge-storage.js";

const set = (path, value) => ({ type: "set", path, value });
const rect = (x, y) => ({ component: "core/rect", data: {}, x, y });
const start = { nodes: { n: rect(1, 2) }, edges: {}, variables: {}, functions: {}, components: { "core/rect": "v1" } };
const edit = (name, author, ...operations) => ({ name, author, operations });

async function setup(bytes) {
	const storage = createAutomergeStorage(createMemoryPersistence());
	if (bytes) await storage.adopt(bytes);
	else await storage.create(start);
	const room = createDocumentRoom({ storage, send() {}, accounts: true });
	return { storage, room };
}

async function sync(left, right) {
	const a = left.peer();
	const b = right.peer();
	for (let round = 0; round < 20; round++) {
		const fromLeft = await a.generate();
		if (fromLeft) await b.receive(fromLeft);
		const fromRight = await b.generate();
		if (fromRight) await a.receive(fromRight);
		if (!fromLeft && !fromRight) return;
	}
	throw new Error("sync did not settle");
}

test("whole Restore diffs against earlier queued edits, restores versions, and undoes in one step", async () => {
	const { room, storage } = await setup();
	const changed = room.apply(edit("edit", "grace",
		set(["components", "core/rect"], "v2"),
		set(["nodes", "n", "x"], 10),
		{ type: "insert", path: ["nodes", "new"], value: rect(3, 4) },
		{ type: "insert", path: ["variables", "value"], value: 4 },
		{ type: "insert", path: ["functions", "f"], value: { nodes: ["new"] } },
		{ type: "insert", path: ["edges", "wire"], value: { from: { node: "n" }, to: { node: "new" } } },
	));
	const restored = room.restoreHistory({ position: 0, author: "ada" });
	await changed;
	assert.deepEqual(await restored, { dropped: [] });
	assert.deepEqual(await room.read(), start);
	assert.deepEqual(storage.documentAtPosition(2), start);
	assert.deepEqual((await room.log()).map(({ name, author }) => [name, author]), [["edit", "grace"], ["restore to Log position 0", "ada"]]);

	await room.undo("ada");
	assert.deepEqual(await room.read(), storage.documentAtPosition(1));
	assert.equal((await room.log()).at(-1).undoes, 2);
});

test("whole Restore does not change Named version markers", async () => {
	const { room, storage } = await setup();
	await room.apply(edit("move x", "ada", set(["nodes", "n", "x"], 10)));
	const heads = storage.headsAtPosition(1);
	await room.apply(edit("name version Moved", "ada", { type: "insert", path: ["namedVersions:Moved"], value: heads }));
	await room.restoreHistory({ position: 0, author: "ada" });
	assert.deepEqual(await room.read(), { ...start, "namedVersions:Moved": heads });
});

test("Restore merges with a collaborator's concurrent edit and Undo preserves the collaborator's field", async () => {
	const { room: left, storage } = await setup();
	await left.apply(edit("move x", "ada", set(["nodes", "n", "x"], 10)));
	const { room: right } = await setup(await storage.save());
	await Promise.all([
		left.restoreHistory({ position: 0, author: "ada" }),
		right.apply(edit("move y", "grace", set(["nodes", "n", "y"], 20))),
	]);
	await sync(left, right);
	for (const room of [left, right]) assert.deepEqual((await room.read()).nodes.n, rect(1, 20));

	await left.undo("ada");
	assert.deepEqual((await left.read()).nodes.n, rect(10, 20));
});
