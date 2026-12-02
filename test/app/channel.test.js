import { test } from "node:test";
import assert from "node:assert/strict";
import { createChannel } from "../../app/channel.js";
import { createComponentLoader } from "../../app/components.js";
import { deepFreeze } from "../support/freeze.js";

const base = deepFreeze({ nodes: { a: { component: "core/rect", x: 0, y: 0, data: {} } }, edges: {}, components: {} });
const move = (x) => ({ type: "set", path: ["nodes", "a", "x"], value: x });

// A socket the test drives by hand, and timers it fires by hand.
function setup() {
	const listeners = {};
	const sent = [];
	const closes = [];
	const socket = { readyState: 1, send: (text) => sent.push(JSON.parse(text)), close: () => closes.push(1), addEventListener: (name, fn) => (listeners[name] = fn) };
	const sockets = [socket];
	const timers = [];
	let ids = 0;
	const channel = createChannel({
		url: "ws://x/ws/doc",
		createSocket: () => (sockets.length > 1 ? sockets.at(-1) : socket),
		id: () => `t${++ids}`,
		timers: { set: (fn, delay) => timers.push({ fn, delay }) && timers.length, clear() {} },
	});
	const receive = (message) => listeners.message({ data: JSON.stringify(message) });
	listeners.open();
	receive({ type: "document", document: base, log: [], position: 0, canEdit: true });
	receive({ type: "view", view: null });
	return { channel, receive, sent, listeners, timers, closes };
}

test("an own Transaction shows at once, and the server's echo keeps the same Document identity", () => {
	const { channel, receive, sent } = setup();
	channel.transact("move a", [move(10)]);
	const shown = channel.state().document;
	assert.equal(shown.nodes.a.x, 10);
	assert.deepEqual(sent.at(-1), { type: "transaction", transaction: { id: "t1", name: "move a", operations: [move(10)] } });
	receive({ type: "transaction", id: "t1", entry: { name: "move a", operations: [move(10)] } });
	assert.equal(channel.state().document, shown);
	assert.equal(channel.state().position, 1);
});

test("another author's entry re-bases pending Transactions on top of it", () => {
	const { channel, receive } = setup();
	channel.transact("move a", [move(10)]);
	receive({ type: "transaction", entry: { name: "rename", operations: [{ type: "set", path: ["nodes", "a", "y"], value: 7 }] } });
	assert.deepEqual([channel.state().document.nodes.a.x, channel.state().document.nodes.a.y], [10, 7]);
	receive({ type: "transaction", id: "t1", entry: { name: "move a", operations: [move(10)] } });
	assert.deepEqual([channel.state().document.nodes.a.x, channel.state().document.nodes.a.y], [10, 7]);
});

test("a rejected Transaction is dropped and the later pending ones re-apply without it; the error is reported", () => {
	const { channel, receive } = setup();
	const errors = [];
	channel.onError((message) => errors.push(message));
	channel.transact("one", [move(1)]);
	channel.transact("two", [{ type: "set", path: ["nodes", "a", "y"], value: 2 }]);
	receive({ type: "rejected", id: "t1", message: "no" });
	assert.deepEqual([channel.state().document.nodes.a.x, channel.state().document.nodes.a.y], [0, 2]);
	assert.deepEqual(errors, ["no"]);
});

test("a preview shows without sending and is cleared by the Transaction that ends the gesture", () => {
	const { channel, sent } = setup();
	const before = sent.length;
	channel.preview([move(50)]);
	assert.equal(channel.state().document.nodes.a.x, 50);
	assert.equal(sent.length, before);
	channel.transact("move a", [move(60)]);
	assert.equal(channel.state().document.nodes.a.x, 60);
});

test("a Transaction that does not apply stays out of the shown Document without throwing", () => {
	const { channel } = setup();
	channel.transact("bad", [{ type: "set", path: ["nodes", "ghost", "x"], value: 1 }]);
	assert.deepEqual(channel.state().document, base);
});

test("View state shows at once, is sent after the debounce, and a renamed node moves it", () => {
	const { channel, sent, timers } = setup();
	channel.setView({ selection: { nodes: ["a"], edges: [] } });
	channel.setView({ selection: { nodes: ["a", "b"], edges: [] } });
	assert.equal(timers.length, 1);
	assert.equal(sent.filter((m) => m.type === "view").length, 0);
	timers[0].fn();
	assert.deepEqual(sent.at(-1), { type: "view", view: { selection: { nodes: ["a", "b"], edges: [] } } });
	channel.transact("rename", [], { rename: { from: "a", to: "z" } });
	assert.deepEqual(channel.state().view.selection.nodes, ["z", "b"]);
});

test("presence, cursors and the followed camera are passed through; a viewer RPC is answered by the registered handler", async () => {
	const { channel, receive, sent } = setup();
	receive({ type: "presence", people: [{ account: "ann", name: "ann", selection: { nodes: [], edges: [] } }] });
	assert.equal(channel.state().people[0].account, "ann");
	receive({ type: "cursor", viewer: "v1", account: "ann", name: "ann", at: { x: 1, y: 2 } });
	assert.deepEqual(channel.state().cursors.v1.at, { x: 1, y: 2 });
	receive({ type: "cursor", viewer: "v1", account: "ann", name: "ann", at: null });
	assert.deepEqual(channel.state().cursors, {});
	channel.follow("ann");
	assert.deepEqual(sent.at(-1), { type: "follow", account: "ann" });
	receive({ type: "camera", account: "ann", camera: { pan: { x: 3, y: 4 }, zoom: 2 } });
	assert.equal(channel.state().camera.zoom, 2);
	channel.onRequest(async ({ method }) => ({ got: method }));
	receive({ type: "request", id: "r1", method: "getOutputs", params: {} });
	await new Promise((resolve) => setImmediate(resolve));
	assert.deepEqual(sent.at(-1), { type: "response", id: "r1", result: { got: "getOutputs" } });
});

test("a dropped socket reconnects with doubling backoff; a close of 4403 is final", () => {
	const { channel, listeners, timers } = setup();
	listeners.close({ code: 1006 });
	assert.equal(channel.state().connected, false);
	assert.equal(timers.at(-1).delay, 500);
	listeners.close({ code: 1006 });
	assert.equal(timers.at(-1).delay, 1000);
	listeners.close({ code: 4403 });
	assert.equal(channel.state().refused, true);
});

test("a reconnect does not send a View state the tab never had (the server's null)", () => {
	const { listeners, receive, sent } = setup();
	listeners.close({ code: 1006 });
	receive({ type: "view", view: null });
	assert.equal(sent.some((message) => message.type === "view"), false);
});

test("component loader: untrusted makers are asked about once, trusted, then imported; declined ones do not run", async () => {
	const listing = [{ name: "core/rect", version: "v1", owner: "core", trusted: true }, { name: "bob/spin", version: "v2", owner: "bob", trusted: false }];
	const imported = [];
	const trusted = [];
	let answer = false;
	const asked = [];
	const load = createComponentLoader({ list: async () => listing.map((entry) => ({ ...entry })), ask: async (makers) => (asked.push(makers), answer), trust: async (account) => trusted.push(account), importModule: async (url) => (imported.push(url), { url }) });
	const held = { "core/rect": "v1", "bob/spin": "v2" };
	let result = await load(held);
	assert.deepEqual(asked, [[{ account: "bob", components: ["bob/spin"] }]]);
	assert.deepEqual(Object.keys(result.components), ["core/rect"]);
	assert.match(result.failures["bob/spin"], /you have not trusted bob/);
	result = await load(held); // declined: not asked again
	assert.equal(asked.length, 1);
	assert.deepEqual(imported, ["/versions/v1/rect.js"]);
	const again = createComponentLoader({ list: async () => listing.map((entry) => ({ ...entry })), ask: async () => true, trust: async (account) => trusted.push(account), importModule: async (url) => ({ url }) });
	result = await again(held);
	assert.deepEqual(trusted, ["bob"]);
	assert.equal(result.components["bob/spin"].url, "/versions/v2/spin.js");
});

test("an own echo that differs from what was sent converges to the server's result", () => {
	const { channel, receive } = setup();
	channel.transact("move a", [move(10)]);
	receive({ type: "transaction", id: "t1", entry: { name: "move a", operations: [move(99)] } });
	assert.equal(channel.state().document.nodes.a.x, 99);
});

test("an entry that does not apply drops the socket to resync and says so", () => {
	const { channel, receive, closes } = setup();
	const errors = [];
	channel.onError((message) => errors.push(message));
	assert.doesNotThrow(() => receive({ type: "transaction", entry: { name: "bad", operations: [{ type: "set", path: ["nodes", "ghost", "x"], value: 1 }] } }));
	assert.match(errors.at(-1), /out of sync/);
	assert.equal(closes.length, 1);
});

test("a fresh Document after a reconnect reports the unsent changes it discarded", () => {
	const { channel, receive, listeners } = setup();
	const errors = [];
	channel.onError((message) => errors.push(message));
	channel.transact("one", [move(1)]);
	channel.transact("two", [move(2)]);
	listeners.close({ code: 1006 });
	receive({ type: "document", document: base, log: [], position: 0, canEdit: true });
	assert.deepEqual(errors, ["2 unsent changes were discarded when the connection was restored"]);
});

test("component loader: two loads at once ask the same question once", async () => {
	const listing = [{ name: "bob/spin", version: "v2", owner: "bob", trusted: false }];
	let asked = 0;
	const load = createComponentLoader({ list: async () => listing.map((entry) => ({ ...entry })), ask: async () => (asked++, await new Promise((r) => setTimeout(r, 20)), true), trust: async () => {}, importModule: async (url) => ({ url }) });
	await Promise.all([load({ "bob/spin": "v2" }), load({ "bob/spin": "v2" })]);
	assert.equal(asked, 1);
});
