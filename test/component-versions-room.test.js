// The room: adding and swapping a Component version are Transactions, and they undo.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocumentRoom } from "../room/document-room.js";
import { createMemoryStorage, EMPTY_DOCUMENT } from "../room/memory-storage.js";
import { holdComponent } from "../core/component-versions.js";

const V1 = "a".repeat(64);
const V2 = "b".repeat(64);

async function setup(document) {
	const room = createDocumentRoom({ storage: createMemoryStorage({ document }), send: () => {} });
	const hold = async (name, version) => room.apply({ name, author: "tab-1", operations: holdComponent(await room.read(), "core/add", version) });
	return { room, hold };
}

test("in a room, adding and swapping a version are Transactions that undo and redo", async () => {
	const { room, hold } = await setup({ ...EMPTY_DOCUMENT, components: {} });
	await hold("add core/add", V1);
	await hold("swap core/add", V2);
	assert.equal((await room.read()).components["core/add"], V2);
	assert.deepEqual((await room.log()).map((entry) => entry.name), ["add core/add", "swap core/add"]);

	await room.undo("tab-1");
	assert.equal((await room.read()).components["core/add"], V1, "undoing the swap goes back to the version before");
	await room.undo("tab-1");
	assert.deepEqual((await room.read()).components, {}, "undoing the add takes the version out again");
	await room.redo("tab-1");
	assert.equal((await room.read()).components["core/add"], V1);
});

test("a Document made before the section existed gets it with the first version, and loses it again on undo", async () => {
	const { room, hold } = await setup(EMPTY_DOCUMENT);
	await hold("add core/add", V1);
	assert.deepEqual((await room.read()).components, { "core/add": V1 });
	await room.undo("tab-1");
	assert.equal("components" in (await room.read()), false);
});

test("the other Viewers are sent the Transaction that holds a version", async () => {
	const sent = [];
	const room = createDocumentRoom({ storage: createMemoryStorage(), send: (_connection, message) => sent.push(message) });
	await room.connect("tab-2", { viewer: "tab-2" });
	await room.receive("tab-1", { type: "transaction", transaction: { id: "t1", name: "add core/add", author: "tab-1", operations: holdComponent(await room.read(), "core/add", V1) } });
	assert.deepEqual(sent.find((message) => message.type === "transaction").entry.operations[0].path, ["components"]);
});
