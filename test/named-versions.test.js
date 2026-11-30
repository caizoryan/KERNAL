import { test } from "node:test";
import assert from "node:assert/strict";
import * as Automerge from "@automerge/automerge";
import { createDocumentRoom } from "../room/document-room.js";
import { namedVersions, namedVersionTransaction } from "../room/named-versions.js";
import { createAutomergeStorage, createMemoryPersistence } from "../worker/automerge-storage.js";

const storage = () => createAutomergeStorage(createMemoryPersistence());
const edit = (field, value) => ({ name: field, operations: [{ type: "set", path: [field], value }] });
const add = (room, stored, name, position) => room.applyComputed((doc) => namedVersionTransaction(doc, stored, { name, position }, "owner"));
const roomFor = (stored) => createDocumentRoom({ storage: stored, send() {} });
const versions = async (room, stored) => namedVersions(await room.read(), stored);

test("Branches inherit only the names present at their exact branch point", async () => {
	const parent = storage();
	await parent.create({ x: 0 });
	const room = roomFor(parent);
	await add(room, parent, "Start", 0);
	await room.apply(edit("x", 1));
	await add(room, parent, "Another", 2);
	await room.applyComputed((doc) => namedVersionTransaction(doc, parent, { name: "Start", remove: true }, "owner"));

	const branch = storage();
	const copy = Automerge.clone(Automerge.view(parent.copy(), parent.headsAtPosition(2)));
	await branch.adopt(Automerge.save(copy));

	assert.deepEqual(await versions(roomFor(branch), branch), [{ name: "Start", position: 0 }]);
	assert.deepEqual(await versions(room, parent), [{ name: "Another", position: 2 }]);
});

test("diverged additions survive merge and a named version follows its heads, not its old number", async () => {
	const left = storage();
	await left.create({ x: 0, y: 0 });
	const leftRoom = roomFor(left);
	await leftRoom.apply(edit("x", 1));

	const right = storage();
	const earlier = Automerge.change(Automerge.clone(Automerge.view(left.copy(), left.headsAtPosition(0))), {
		time: 1,
		message: JSON.stringify(edit("y", 1)),
	}, (draft) => { draft.y = 1; });
	await right.adopt(Automerge.save(earlier));

	await add(leftRoom, left, "X", 1);
	const rightRoom = roomFor(right);
	await add(rightRoom, right, "Y", 1);
	const merged = Automerge.merge(Automerge.clone(left.copy()), Automerge.clone(right.copy()));
	await left.adopt(Automerge.save(merged));
	leftRoom.reset();

	const shifted = (await leftRoom.log()).findIndex(({ name }) => name === "x") + 1;
	assert.ok(shifted > 1);
	assert.deepEqual(await versions(leftRoom, left), [{ name: "Y", position: 1 }, { name: "X", position: shifted }]);
	assert.equal(left.documentAtPosition(shifted).x, 1);
});

test("same-name concurrent additions serialize and can be undone", async () => {
	const stored = storage();
	await stored.create({ x: 0 });
	const room = roomFor(stored);
	const outcomes = await Promise.allSettled([add(room, stored, "Start", 0), add(room, stored, "Start", 0)]);
	assert.equal(outcomes.filter(({ status }) => status === "fulfilled").length, 1);
	assert.equal(outcomes.find(({ status }) => status === "rejected").reason.status, 409);
	assert.equal((await room.log()).length, 1);
	await room.undo("owner");
	assert.deepEqual(await versions(room, stored), []);
	await room.redo("owner");
	assert.deepEqual(await versions(room, stored), [{ name: "Start", position: 0 }]);
});
