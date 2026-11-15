// The Document room (seam): one Document's server-side life, over injected storage and send.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { createDocumentRoom } from "../room/document-room.js";
import { createMemoryStorage } from "../room/memory-storage.js";

const add = (id) => ({
	name: "add node",
	author: "tab-1",
	operations: [{ type: "insert", path: ["nodes", id], value: { component: "number", x: 0, y: 0, data: { value: 1 } } }],
});
const set = (path, value) => ({ type: "set", path, value });

// A room whose sent messages are kept per connection.
function setup({ storage = createMemoryStorage(), ...options } = {}) {
	const sent = new Map();
	const room = createDocumentRoom({ storage, send: (connection, message) => sent.get(connection).push(message), ...options });
	const join = async (connection, details = {}) => {
		sent.set(connection, []);
		await room.connect(connection, { viewer: connection, ...details });
		return sent.get(connection);
	};
	return { room, storage, sent, join };
}

test("the room imports nothing from Node, the file system or ws", async () => {
	for (const file of await readdir(new URL("../room/", import.meta.url))) {
		const source = await readFile(new URL(`../room/${file}`, import.meta.url), "utf8");
		const imports = [...source.matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)].map((match) => match[1]);
		for (const specifier of imports) assert.ok(specifier.startsWith("."), `${file} imports ${specifier}`);
	}
});

test("connecting sends the Document, the recent Log with its position, and the Viewer's view state", async () => {
	const { room, join } = setup({ recent: 2 });
	for (const id of ["a", "b", "c"]) await room.apply(add(id));

	const messages = await join("tab-2");

	assert.equal(messages[0].type, "document");
	assert.deepEqual(Object.keys(messages[0].document.nodes), ["a", "b", "c"]);
	assert.deepEqual(messages[0].log.map((entry) => entry.position), [2, 3]);
	assert.equal(messages[0].position, 3);
	assert.deepEqual(messages[1], { type: "view", view: null });
});

test("a Viewer's view state is kept per Viewer, returned on reconnect, and seeded with its viewport", async () => {
	const { room, join } = setup();
	await join("one");
	await room.receive("one", { type: "view", view: { zoom: 2 } });

	room.disconnect("one");
	const again = await join("one-again", { viewer: "one" });
	assert.deepEqual(again[1], { type: "view", view: { zoom: 2 } });
	assert.deepEqual(room.view("one"), { zoom: 2 });

	const sized = await join("two", { viewport: { width: 800, height: 600 } });
	assert.deepEqual(sized[1].view, { viewport: { width: 800, height: 600 } });
	const bad = await join("three", { viewport: { width: 0, height: 600 } });
	assert.equal(bad[1].view, null);
	const headless = await join("four", { headless: true, viewport: { width: 8, height: 6 } });
	assert.equal(headless[1].view, null);
	assert.deepEqual(Object.keys(room.views()).sort(), ["one", "two"]);
});

test("transactions apply in arrival order and are broadcast to every Viewer, the sender included", async () => {
	const { room, join } = setup();
	const one = await join("one");
	const two = await join("two");

	await Promise.all([
		room.receive("one", { type: "transaction", transaction: { id: "t1", ...add("a") } }),
		room.receive("two", { type: "transaction", transaction: { id: "t2", ...add("b") } }),
	]);

	for (const messages of [one, two]) {
		const entries = messages.filter((m) => m.type === "transaction").map((m) => m.entry);
		assert.deepEqual(entries.map((entry) => [entry.position, entry.id]), [[1, "t1"], [2, "t2"]]);
	}
	assert.deepEqual(Object.keys((await room.read()).nodes), ["a", "b"]);
});

test("a failing transaction is rejected to its sender only, changes nothing and is not logged", async () => {
	const { room, join, storage } = setup();
	const one = await join("one");
	const two = await join("two");

	await room.receive("one", {
		type: "transaction",
		transaction: { id: "bad", name: "bad", author: "tab-1", operations: [set(["nodes", "missing", "x"], 1)] },
	});

	assert.equal(one.at(-1).type, "rejected");
	assert.equal(one.at(-1).id, "bad");
	assert.ok(one.at(-1).message.length > 0);
	assert.deepEqual(two.filter((m) => m.type !== "document" && m.type !== "view"), []);
	assert.deepEqual(await room.log(), []);
	assert.deepEqual((await storage.load()).log, []);
});

test("an unknown message type is ignored, and undo with nothing to undo is rejected", async () => {
	const { room, join } = setup();
	const one = await join("one");
	await room.receive("one", { type: "nonsense" });
	assert.equal(one.length, 2);
	await room.receive("one", { type: "undo", author: "tab-1" });
	assert.match(one.at(-1).message, /nothing to undo/);
});

test("undo and redo are broadcast like any other transaction", async () => {
	const { room, join } = setup();
	const one = await join("one");
	const two = await join("two");
	await room.receive("one", { type: "transaction", transaction: { id: "t1", ...add("a") } });

	await room.receive("two", { type: "undo", author: "tab-2" });
	assert.deepEqual((await room.read()).nodes, {});
	await room.receive("two", { type: "redo", author: "tab-2" });
	assert.deepEqual(Object.keys((await room.read()).nodes), ["a"]);

	for (const messages of [one, two]) {
		const names = messages.filter((m) => m.type === "transaction").map((m) => m.entry.name);
		assert.deepEqual(names, ["add node", "undo add node", "redo add node"]);
	}
});

test("a rename moves every Viewer's selection with it, and the broadcast entry carries the rename", async () => {
	const { room, join } = setup();
	await join("one");
	await join("two");
	await room.apply(add("a"));
	await room.receive("one", { type: "view", view: { selection: { nodes: ["a"], edges: [], ties: [] } } });

	const entry = await room.apply({ name: "rename node", author: "tab-1", operations: [], rename: { from: "a", to: "z" } });

	assert.deepEqual(entry.rename, { from: "a", to: "z" });
	assert.deepEqual(room.view("one").selection.nodes, ["z"]);
});

test("a disconnected Viewer receives nothing more, and its view state stays", async () => {
	const { room, join, sent } = setup();
	await join("one");
	room.disconnect("one");
	await room.apply(add("a"));
	assert.equal(sent.get("one").length, 2);
});

test("a snapshot is saved on request and records the Log position it includes", async () => {
	const { room, storage } = setup();
	await room.apply(add("a"));
	assert.equal((await storage.load()).snapshot.logPosition, 0);
	await room.receive("nobody", { type: "snapshot" });
	const { snapshot } = await storage.load();
	assert.equal(snapshot.logPosition, 1);
	assert.deepEqual(Object.keys(snapshot.document.nodes), ["a"]);
});

test("snapshotIfChanged saves only when the Log has grown past the last snapshot", async () => {
	const { room, storage } = setup();
	assert.equal(await room.snapshotIfChanged(), false);
	await room.apply(add("a"));
	assert.equal(await room.snapshotIfChanged(), true);
	assert.equal(await room.snapshotIfChanged(), false);
	assert.equal((await storage.load()).snapshot.logPosition, 1);
});

test("a new room over the same storage equals the old one, including entries after the last snapshot, and undo order survives", async () => {
	const storage = createMemoryStorage();
	const first = setup({ storage }).room;
	await first.apply(add("a"));
	await first.apply({ name: "set", author: "t", operations: [set(["nodes", "a", "data", "value"], 2)] });
	await first.snapshot();
	await first.apply({ name: "set", author: "t", operations: [set(["nodes", "a", "data", "value"], 3)] });
	await first.undo("t");

	const second = setup({ storage }).room;
	assert.deepEqual(await second.read(), await first.read());
	assert.deepEqual(await second.log(), await first.log());
	assert.equal((await second.apply({ name: "set", author: "t", operations: [set(["nodes", "a", "data", "value"], 4)] })).position, 5);
	await assert.rejects(second.redo("t"), /nothing to redo/);
});

test("a Document missing from storage rejects the connection", async () => {
	const { join } = setup({ storage: createMemoryStorage({ missing: true }) });
	await assert.rejects(join("one"), /no Document/);
});
