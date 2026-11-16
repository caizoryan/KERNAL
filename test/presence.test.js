// Presence (seam): who has a Document open and what they have selected, as the room sends it, and
// how the Board turns that into names and coloured selections. Pan, zoom and the rest of a View
// state never travel; presence is only ever read, never applied to anyone's own view.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocumentRoom } from "../room/document-room.js";
import { createMemoryStorage } from "../room/memory-storage.js";
import { presenceColour, otherSelections, whoIsHere } from "../core/presence.js";

function setup() {
	const sent = new Map();
	const room = createDocumentRoom({ storage: createMemoryStorage(), send: (connection, message) => sent.get(connection).push(message) });
	const join = async (connection, details = {}) => {
		sent.set(connection, []);
		await room.connect(connection, { viewer: connection, ...details });
	};
	const presence = (connection) => sent.get(connection).filter((message) => message.type === "presence").at(-1)?.people;
	const select = (connection, nodes, extra = {}) => room.receive(connection, { type: "view", view: { selection: { nodes, edges: [], ties: [] }, ...extra } });
	return { room, sent, join, presence, select };
}

test("a Viewer who connects is told who is here, and the others are told of them", async () => {
	const { join, presence } = setup();
	await join("tab-a", { account: { username: "ada" } });
	assert.deepEqual(presence("tab-a"), [{ username: "ada", selection: { nodes: [], edges: [], ties: [] } }]);

	await join("tab-b", { account: { username: "bo" } });

	assert.deepEqual(presence("tab-b").map((person) => person.username), ["ada", "bo"]);
	assert.deepEqual(presence("tab-a").map((person) => person.username), ["ada", "bo"]);
});

test("a Viewer's selection reaches the others, without its pan or zoom", async () => {
	const { join, presence, select } = setup();
	await join("tab-a", { account: { username: "ada" } });
	await join("tab-b", { account: { username: "bo" } });

	await select("tab-a", ["n1", "n2"], { pan: { x: 40, y: 9 }, zoom: 2 });

	const ada = presence("tab-b").find((person) => person.username === "ada");
	assert.deepEqual(ada, { username: "ada", selection: { nodes: ["n1", "n2"], edges: [], ties: [] } });
});

test("a view change that leaves the selection alone sends nothing", async () => {
	const { join, sent, select } = setup();
	await join("tab-a", { account: { username: "ada" } });
	await join("tab-b", { account: { username: "bo" } });
	await select("tab-a", ["n1"]);
	const before = sent.get("tab-b").length;

	await select("tab-a", ["n1"], { pan: { x: 5, y: 5 } });

	assert.equal(sent.get("tab-b").length, before);
});

test("a Viewer who disconnects is gone from everyone's list", async () => {
	const { room, join, presence, select } = setup();
	await join("tab-a", { account: { username: "ada" } });
	await join("tab-b", { account: { username: "bo" } });
	await select("tab-b", ["n1"]);

	room.disconnect("tab-b");

	assert.deepEqual(presence("tab-a").map((person) => person.username), ["ada"]);
});

test("one Account in two tabs is one person, holding both selections; leaving one tab keeps them here", async () => {
	const { room, join, presence, select } = setup();
	await join("tab-a1", { account: { username: "ada" }, viewer: "a1" });
	await join("tab-a2", { account: { username: "ada" }, viewer: "a2" });
	await join("tab-b", { account: { username: "bo" } });
	await select("tab-a1", ["n1"]);
	await select("tab-a2", ["n2"]);

	assert.deepEqual(presence("tab-b").find((person) => person.username === "ada").selection.nodes, ["n1", "n2"]);
	room.disconnect("tab-a1");
	assert.deepEqual(presence("tab-b").find((person) => person.username === "ada").selection.nodes, ["n2"]);
});

test("a renamed node moves other people's selections with it", async () => {
	const { room, join, presence, select } = setup();
	await join("tab-a", { account: { username: "ada" } });
	await join("tab-b", { account: { username: "bo" } });
	await room.apply({ name: "add", author: "ada", operations: [{ type: "insert", path: ["nodes", "n1"], value: { component: "number", x: 0, y: 0, data: { value: 1 } } }] });
	await select("tab-a", ["n1"]);

	await room.apply({ name: "rename", author: "ada", operations: [{ type: "insert", path: ["nodes", "n9"], value: { component: "number", x: 0, y: 0, data: { value: 1 } } }, { type: "remove", path: ["nodes", "n1"] }], rename: { from: "n1", to: "n9" } });

	assert.deepEqual(presence("tab-b").find((person) => person.username === "ada").selection.nodes, ["n9"]);
});

test("Viewers with no Account, and headless ones, are not people; with none, nothing is sent", async () => {
	const { join, sent, presence, select } = setup();
	await join("tab-x"); // no Accounts
	await select("tab-x", ["n1"]);
	assert.equal(sent.get("tab-x").some((message) => message.type === "presence"), false);

	await join("tab-a", { account: { username: "ada" } });
	await join("tab-h", { account: { username: "ada" }, headless: true });
	assert.deepEqual(presence("tab-a").map((person) => person.username), ["ada"]);
});

test("a person's colour is the same every time and mostly differs between people", () => {
	assert.equal(presenceColour("ada"), presenceColour("ada"));
	assert.match(presenceColour("ada"), /^#[0-9a-f]{6}$/);
	const names = ["ada", "bo", "cy", "di", "ed", "fay"];
	assert.ok(new Set(names.map(presenceColour)).size >= 5);
});

test("the Board names the others, not me, once each and in order", () => {
	const people = [
		{ username: "bo", selection: { nodes: [], edges: [], ties: [] } },
		{ username: "ada", selection: { nodes: ["n1"], edges: [], ties: [] } },
		{ username: "me", selection: { nodes: ["n3"], edges: [], ties: [] } },
	];
	assert.deepEqual(whoIsHere(people, "me"), ["ada", "bo"]);
});

test("the Board draws each other person's selection in their colour, nothing for an empty one or mine", () => {
	const people = [
		{ username: "bo", selection: { nodes: [], edges: [], ties: [] } },
		{ username: "ada", selection: { nodes: ["n1"], edges: ["e1"], ties: [] } },
		{ username: "me", selection: { nodes: ["n3"], edges: [], ties: [] } },
	];
	assert.deepEqual(otherSelections(people, "me"), [{ username: "ada", colour: presenceColour("ada"), nodes: ["n1"], edges: ["e1"], ties: [] }]);
});

test("a room woken from hibernation puts its connections back from what was kept: nothing is sent, and they are still people here", async () => {
	const { room, sent, join, presence, select } = setup();
	await join("tab-a", { account: { username: "ada" } });
	await select("tab-a", ["n1"]);
	const kept = room.views();

	// A new room, as after eviction: the view states come back first, then each connection from its attachment.
	const woken = setup();
	woken.sent.set("tab-a", []);
	woken.sent.set("tab-b", []);
	woken.room.loadViews(kept);
	woken.room.restore("tab-a", { viewer: "tab-a", username: "ada" });
	assert.deepEqual(woken.sent.get("tab-a"), [], "a restored connection is sent nothing");
	await woken.join("tab-b", { account: { username: "bo" } });
	assert.deepEqual(woken.presence("tab-b").map((person) => person.username), ["ada", "bo"]);
	assert.deepEqual(woken.presence("tab-b")[0].selection.nodes, ["n1"], "ada's selection survived the sleep");
	assert.deepEqual(woken.presence("tab-a").map((person) => person.username), ["ada", "bo"], "and she is told when others come");
	assert.ok(sent.size && presence("tab-a"));
});

test("a follower is sent the followed Account's camera on follow and as it changes, never the others", async () => {
	const { join, sent, select, room } = setup();
	await join("tab-a", { account: { username: "ada" } });
	await join("tab-b", { account: { username: "bo" } });
	await join("tab-c", { account: { username: "cy" } });
	const cameras = (connection) => sent.get(connection).filter((message) => message.type === "camera");
	await select("tab-a", [], { pan: { x: 1, y: 2 }, zoom: 1.5 });

	await room.receive("tab-b", { type: "follow", username: "ada" });
	assert.deepEqual(cameras("tab-b"), [{ type: "camera", username: "ada", camera: { pan: { x: 1, y: 2 }, zoom: 1.5 } }]);

	await select("tab-a", [], { pan: { x: 5, y: 6 }, zoom: 2 });
	assert.equal(cameras("tab-b").at(-1).camera.zoom, 2);
	assert.equal(cameras("tab-c").length, 0);

	await room.receive("tab-b", { type: "follow", username: null });
	await select("tab-a", [], { pan: { x: 0, y: 0 }, zoom: 3 });
	assert.equal(cameras("tab-b").length, 2);
});

test("following logic: same camera, still here, took over", async () => {
	const { cameraOf, sameCamera, stillHere, tookOver } = await import("../core/follow.js");
	const a = cameraOf({ pan: { x: 1, y: 2 }, zoom: 2, selection: {} });
	assert.equal(cameraOf({}), null);
	assert.ok(sameCamera(a, { pan: { x: 1, y: 2 }, zoom: 2 }));
	assert.ok(!sameCamera(a, { pan: { x: 1, y: 3 }, zoom: 2 }));
	assert.ok(stillHere("ada", [{ username: "ada" }]));
	assert.ok(!stillHere("ada", []));
	assert.ok(!tookOver(null, a));
	assert.ok(!tookOver(a, { ...a }));
	assert.ok(tookOver(a, { pan: { x: 9, y: 2 }, zoom: 2 }));
});
