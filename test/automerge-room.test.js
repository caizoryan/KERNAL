// The Document room over an Automerge copy (seam: the room, with Automerge-backed storage handed in).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { createDocumentRoom } from "../room/document-room.js";
import { createAutomergeStorage, createMemoryPersistence } from "../worker/automerge-storage.js";

const add = (id, author = "tab-1") => ({
	name: "add node",
	author,
	operations: [{ type: "insert", path: ["nodes", id], value: { component: "number", x: 0, y: 0, data: { value: 1.5 } } }],
});
const set = (path, value) => ({ type: "set", path, value });

// A room over Automerge storage; `restart` is a new room over the same persisted bytes.
async function setup(persistence = createMemoryPersistence()) {
	const storage = createAutomergeStorage(persistence);
	await storage.create();
	const sent = [];
	const room = createDocumentRoom({ storage, send: (connection, message) => sent.push(message) });
	return { room, sent, persistence, storage, restart: () => setup(persistence) };
}

test("a Transaction is applied, broadcast, and read back as the same plain Document", async () => {
	const { room, sent } = await setup();
	await room.connect("a", { viewer: "a" });
	const entry = await room.apply(add("n1"));

	assert.equal(entry.position, 1);
	assert.deepEqual(sent.at(-1), { type: "transaction", entry });
	const document = await room.read();
	assert.deepEqual(document.nodes.n1, { component: "number", x: 0, y: 0, data: { value: 1.5 } });
	assert.equal(Object.getPrototypeOf(document), Object.prototype); // plain, not an Automerge proxy
});

test("the Log (name, author) and undo and redo survive a restart", async () => {
	const first = await setup();
	await first.room.apply(add("n1", "ana"));
	await first.room.apply({ name: "move", author: "ana", operations: [set(["nodes", "n1", "x"], 40)] });
	await first.room.undo("ana");

	const second = await first.restart();
	const log = await second.room.log();
	assert.deepEqual(log.map((entry) => [entry.name, entry.author]), [["add node", "ana"], ["move", "ana"], ["undo move", "ana"]]);
	assert.equal((await second.room.read()).nodes.n1.x, 0);

	await second.room.redo("ana"); // the redo order was rebuilt too
	assert.equal((await second.room.read()).nodes.n1.x, 40);
	await second.room.undo("ana");
	await second.room.undo("ana");
	assert.deepEqual(Object.keys((await second.room.read()).nodes), []);
});

test("a snapshot compacts the changes and the Document and Log are unchanged after a restart", async () => {
	const first = await setup();
	await first.room.apply(add("n1"));
	await first.room.apply(add("n2"));
	await first.room.snapshot();
	assert.equal((await first.persistence.read()).changes.length, 0);
	await first.room.apply(add("n3"));

	const second = await first.restart();
	assert.deepEqual(Object.keys((await second.room.read()).nodes).sort(), ["n1", "n2", "n3"]);
	assert.equal((await second.room.log()).length, 3);
});

test("a Transaction that does not apply is rejected and leaves the stored copy alone", async () => {
	const first = await setup();
	await first.room.apply(add("n1"));
	await assert.rejects(first.room.apply({ name: "bad", author: "x", operations: [set(["nodes", "gone", "x"], 1)] }));

	const second = await first.restart();
	assert.equal((await second.room.log()).length, 1);
});

test("a Transaction with no Operations still takes a place in the Log", async () => {
	const first = await setup();
	await first.room.apply({ name: "nothing", author: "x", operations: [] });
	assert.equal((await (await first.restart()).room.log()).length, 1);
});

test("arrays, nested values and removals match what the Operations do to a plain Document", async () => {
	const { room, restart } = await setup();
	await room.apply({ name: "seed", author: "x", operations: [{ type: "insert", path: ["nodes", "n"], value: { list: [1, 2, 3], deep: { a: null, s: "text" } } }] });
	await room.apply({
		name: "edit",
		author: "x",
		operations: [
			{ type: "insert", path: ["nodes", "n", "list", 1], value: 9 },
			{ type: "remove", path: ["nodes", "n", "list", 0] },
			set(["nodes", "n", "deep", "s"], "other"),
			{ type: "remove", path: ["nodes", "n", "deep", "a"] },
		],
	});
	const expected = { list: [9, 2, 3], deep: { s: "other" } };
	assert.deepEqual((await room.read()).nodes.n, expected);
	assert.deepEqual((await (await restart()).room.read()).nodes.n, expected);
});

test("nothing the browser loads imports Automerge", async () => {
	for (const directory of ["app", "core", "components", "room", "vendor"]) {
		for (const file of await readdir(new URL(`../${directory}/`, import.meta.url), { recursive: true })) {
			if (!file.endsWith(".js")) continue;
			const source = await readFile(new URL(`../${directory}/${file}`, import.meta.url), "utf8");
			assert.ok(!/@automerge/.test(source), `${directory}/${file} mentions Automerge`);
		}
	}
});
