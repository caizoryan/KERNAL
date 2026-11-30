import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocumentRoom } from "../room/document-room.js";
import { createAutomergeStorage, createMemoryPersistence } from "../worker/automerge-storage.js";

function room(persistence = createMemoryPersistence()) {
	const storage = createAutomergeStorage(persistence);
	const sent = [];
	return { room: createDocumentRoom({ storage, send: (_, message) => sent.push(message) }), storage, persistence, sent };
}

const sign = async (target, source) => JSON.stringify([target, source]);
const edit = (name, operations) => ({ name, author: "designer", operations });

test("a Log-only merge advances live Viewers and survives restarting the room", async () => {
	const original = room();
	await original.storage.create();
	await original.room.ready();
	const branchHeads = await original.storage.heads();
	const branch = room();
	await branch.storage.adopt(await original.room.copyForHistoryMerge());
	await branch.room.apply(edit("empty branch edit", []));
	await original.room.connect("viewer");

	const bytes = await branch.room.copyForHistoryMerge();
	const { preview } = await original.room.mergeHistory(bytes, { branchHeads, sign }, "merge branch");
	assert.deepEqual(preview.after, preview.before);
	assert.equal((await original.room.log()).length, 0);
	assert.equal(original.sent.some((message) => message.type === "transaction"), false);
	const { status } = await original.room.mergeHistory(bytes, { branchHeads, sign, token: preview.token }, "merge branch");
	assert.equal(status, undefined);
	const message = original.sent.at(-1);
	assert.equal(message.type, "transaction");
	assert.deepEqual(message.entry, { name: "merge branch", author: "sync", position: 1, operations: [], inverse: [] });
	const restarted = room(original.persistence);
	assert.deepEqual((await restarted.room.log()).map(({ name }) => name), ["empty branch edit"]);
	assert.deepEqual(await restarted.room.read(), preview.after);
});
