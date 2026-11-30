import { test } from "node:test";
import assert from "node:assert/strict";
import * as Automerge from "@automerge/automerge";
import { createAutomergeStorage, createMemoryPersistence } from "../worker/automerge-storage.js";
import { browserModule } from "./support/browser-module.js";

const { connect } = await browserModule("app/channel.js");

class Socket {
	static OPEN = 1;
	static all = [];
	listeners = {};
	sent = [];
	readyState = 0;
	constructor() { Socket.all.push(this); }
	addEventListener(type, listener) { this.listeners[type] = listener; }
	send(data) { this.sent.push(JSON.parse(data)); }
	open() { this.readyState = Socket.OPEN; this.listeners.open(); }
	message(message) { return this.listeners.message({ data: JSON.stringify(message), target: this }); }
	historyRequests() { return this.sent.filter(({ type }) => type === "history"); }
}

const snapshot = (x) => ({ nodes: { a: { x } }, edges: {}, ties: {} });
const move = (x) => [{ type: "set", path: ["nodes", "a", "x"], value: x }];
const elapsed = (ms = 140) => new Promise((resolve) => setTimeout(resolve, ms));

function page() {
	const globals = { WebSocket: Socket, location: { protocol: "http:", host: "localhost", search: "" }, innerWidth: 800, innerHeight: 600 };
	const old = Object.fromEntries(Object.keys(globals).map((key) => [key, globalThis[key]]));
	Object.assign(globalThis, globals);
	Socket.all = [];
	return () => Object.assign(globalThis, old);
}

async function subscribe(viewer, state = null) {
	const channel = connect("document", viewer);
	const socket = Socket.all.at(-1);
	socket.open();
	await socket.message({ type: "document", document: snapshot(3), position: 3, canEdit: true });
	await socket.message({ type: "view", view: state });
	return { channel, socket };
}

const history = (request, x) => ({ ...request, document: snapshot(x) });

test("scrubbing is debounced and per Viewer; replies cannot rewind the live channel", async (t) => {
	t.after(page());
	const { channel, socket } = await subscribe("tab-a");
	const other = await subscribe("tab-b");
	channel.preview(move(100));
	assert.deepEqual(channel.document(), snapshot(100));
	channel.seek(0);
	channel.seek(1);
	assert.equal(channel.historyPending(), true);
	assert.deepEqual(channel.document(), snapshot(3), "entering History clears an ongoing preview");
	assert.deepEqual(socket.historyRequests(), []);
	channel.transact("move in the past", move(9));
	channel.preview(move(9));
	channel.undo();
	channel.redo();
	await elapsed();
	const [first] = socket.historyRequests();
	assert.equal(socket.historyRequests().length, 1);
	assert.equal(first.position, 1);
	assert.deepEqual(socket.sent.filter(({ type }) => ["transaction", "undo", "redo"].includes(type)), []);
	assert.deepEqual(other.socket.sent.map(({ type }) => type), ["subscribe"]);
	assert.deepEqual(other.channel.document(), snapshot(3));

	channel.seek(2);
	await elapsed();
	const second = socket.historyRequests().at(-1);
	await socket.message(history(second, 2));
	await socket.message(history(first, 1));
	assert.equal(channel.historyPending(), false);
	assert.deepEqual(channel.document(), snapshot(2), "an older reply is ignored");
	assert.equal(channel.displayedPosition(), 2);
	assert.equal(socket.sent.find(({ type }) => type === "view").view.historyPosition, 2);

	const incoming = { type: "transaction", entry: { position: 4, author: "tab-b", time: 1000, operations: move(4) } };
	await socket.message(incoming);
	await other.socket.message(incoming);
	assert.deepEqual(channel.document(), snapshot(2));
	assert.equal(channel.livePosition(), 4);
	assert.deepEqual(other.channel.document(), snapshot(4));
	channel.seek(channel.livePosition());
	assert.equal(channel.lookingBack(), false);
	assert.deepEqual(channel.document(), snapshot(4));
	assert.equal(channel.view().historyPosition, null);
	await elapsed(230);
	assert.equal(socket.sent.filter(({ type }) => type === "view").at(-1).view.historyPosition, null);
});

test("a reloaded Viewer restores its past position, and requests it again after a Log reorder", async (t) => {
	t.after(page());
	const { channel, socket } = await subscribe("tab-a", { historyPosition: 1, zoom: 2 });
	assert.equal(channel.canEdit(), true);
	await socket.message({ type: "access", canEdit: false });
	assert.equal(channel.canEdit(), false);
	await elapsed();
	await socket.message(history(socket.historyRequests().at(-1), 1));
	assert.deepEqual(channel.document(), snapshot(1));
	const timeline = [1, 2, 3, 4].map((time) => ({ author: "ana", time, interleaved: time > 1 }));
	await socket.message({ type: "transaction", timeline, log: [], entry: { position: 4, author: "sync", operations: [] } });
	assert.equal(channel.historyPending(), true);
	assert.deepEqual(channel.timeline(), timeline);
	await elapsed();
	const request = socket.historyRequests().at(-1);
	assert.equal(request.position, 1);
	await socket.message(history(request, -1));
	assert.deepEqual(channel.document(), snapshot(-1));
	assert.equal(channel.view().zoom, 2);
	channel.seek(0);
	await elapsed();
	const late = socket.historyRequests().at(-1);
	channel.goLive();
	await socket.message(history(late, 0));
	assert.deepEqual(channel.document(), snapshot(3));
	await elapsed(230);
});

test("timeline uses Log order, seconds for legacy times, and marks combined offline work", async () => {
	const seed = Automerge.from({ x: 0, y: 0 });
	const at = (base, time, author, key, entryTime) => Automerge.change(base, { time, message: JSON.stringify({ author, time: entryTime, operations: [{ type: "set", path: [key], value: 1 }] }) }, (draft) => { draft[key] = 1; });
	const left = at(Automerge.clone(seed), 10, "ana", "x");
	const right = at(Automerge.clone(seed), 2100, "bo", "y", 2100001);
	const storage = createAutomergeStorage(createMemoryPersistence());
	await storage.adopt(Automerge.save(Automerge.merge(left, right)));
	assert.deepEqual(storage.historyTimeline(), [
		{ author: "ana", time: 10000, interleaved: false },
		{ author: "bo", time: 2100001, interleaved: true },
	]);
});
