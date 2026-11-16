// Live cursors: the room relays them to the others and keeps nothing; the sender is throttled.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocumentRoom } from "../room/document-room.js";
import { createMemoryStorage } from "../room/memory-storage.js";
import { CURSOR_INTERVAL, createCursorSender, applyCursor, otherCursors } from "../core/cursors.js";

function setup() {
	const sent = new Map();
	const room = createDocumentRoom({ storage: createMemoryStorage(), send: (connection, message) => sent.get(connection).push(message) });
	const join = async (connection, details = {}) => {
		sent.set(connection, []);
		await room.connect(connection, { viewer: connection, ...details });
	};
	const cursors = (connection) => sent.get(connection).filter((message) => message.type === "cursor");
	return { room, sent, join, cursors };
}

test("a cursor reaches everyone but its sender, with the viewer and username", async () => {
	const { room, join, cursors } = setup();
	await join("a", { account: { username: "ada" } });
	await join("b", { account: { username: "bo" } });
	await join("c");
	await room.receive("a", { type: "cursor", at: { x: 10, y: -4 } });
	const expected = [{ type: "cursor", viewer: "a", username: "ada", at: { x: 10, y: -4 } }];
	assert.deepEqual(cursors("b"), expected);
	assert.deepEqual(cursors("c"), expected);
	assert.deepEqual(cursors("a"), []);
	await room.receive("c", { type: "cursor", at: { x: 1, y: 2 } });
	assert.deepEqual(cursors("a"), [{ type: "cursor", viewer: "c", username: null, at: { x: 1, y: 2 } }]);
});

test("a cursor is not in the Log and does not change the Document", async () => {
	const { room, join, sent } = setup();
	await join("a");
	await join("b");
	const before = JSON.stringify(await room.read());
	await room.receive("a", { type: "cursor", at: { x: 5, y: 5 } });
	assert.equal(JSON.stringify(await room.read()), before);
	assert.deepEqual(await room.log(), []);
	assert.equal(sent.get("b").some((message) => message.type === "transaction"), false);
	assert.equal(room.view("a")?.cursor, undefined);
});

test("disconnecting relays at: null for that Viewer; leaving the Board does too", async () => {
	const { room, join, cursors } = setup();
	await join("a", { account: { username: "ada" } });
	await join("b");
	await room.receive("a", { type: "cursor", at: null });
	assert.deepEqual(cursors("b").at(-1), { type: "cursor", viewer: "a", username: "ada", at: null });
	room.disconnect("a");
	assert.deepEqual(cursors("b").at(-1), { type: "cursor", viewer: "a", username: "ada", at: null });
	assert.equal(cursors("b").length, 2);
});

test("a headless connection's cursor is ignored, and it is sent none", async () => {
	const { room, join, cursors } = setup();
	await join("a");
	await join("robot", { headless: true });
	await room.receive("robot", { type: "cursor", at: { x: 1, y: 1 } });
	assert.deepEqual(cursors("a"), []);
	await room.receive("a", { type: "cursor", at: { x: 2, y: 2 } });
	assert.deepEqual(cursors("robot"), []);
	room.disconnect("robot");
	assert.deepEqual(cursors("a"), []);
});

test("the sender sends the latest position once per interval, nothing while still, null on leaving", () => {
	const out = [];
	const timers = [];
	const sender = createCursorSender({
		send: (message) => out.push(message),
		schedule: (fn, ms) => (timers.push({ fn, ms }), timers.length),
		cancel: (id) => (timers[id - 1].cancelled = true),
	});
	sender.move({ x: 1, y: 1 });
	sender.move({ x: 2, y: 2 });
	sender.move({ x: 3, y: 3 });
	assert.equal(timers.length, 1);
	assert.equal(timers[0].ms, CURSOR_INTERVAL);
	assert.deepEqual(out, []);
	timers[0].fn();
	assert.deepEqual(out, [{ type: "cursor", at: { x: 3, y: 3 } }]);
	assert.equal(timers.length, 1); // still pointer: no further timer
	sender.move({ x: 4, y: 4 });
	assert.equal(timers.length, 2);
	sender.leave();
	assert.equal(timers[1].cancelled, true);
	assert.deepEqual(out.at(-1), { type: "cursor", at: null });
	assert.equal(out.length, 2);
});

test("cursors held by viewer; yours and your Account's are hidden; no username is a guest", () => {
	let held = {};
	held = applyCursor(held, { viewer: "a", username: "ada", at: { x: 1, y: 2 } });
	held = applyCursor(held, { viewer: "b", username: null, at: { x: 3, y: 4 } });
	held = applyCursor(held, { viewer: "c", username: "me", at: { x: 5, y: 6 } });
	held = applyCursor(held, { viewer: "d", username: "bo", at: { x: 7, y: 8 } });
	assert.deepEqual(otherCursors(held, { viewer: "d", username: "me" }).map((cursor) => [cursor.viewer, cursor.name]), [["a", "ada"], ["b", "guest"]]);
	held = applyCursor(held, { viewer: "a", username: "ada", at: null });
	assert.equal("a" in held, false);
});
