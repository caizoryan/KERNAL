import { test } from "node:test";
import assert from "node:assert/strict";
import { browserModule } from "./support/browser-module.js";
import { renameNode } from "../core/edits.js";
const { connect } = await browserModule("app/channel.js");

// Exercise the actual socket lifecycle, not a prune helper called by a test instead of the channel.
test("channel prunes remote node/Edge/Tie removals, preserves rename and local delete/undo", async () => {
 class Socket {
  static OPEN = 1;
  constructor() { this.listeners = {}; this.sent = []; this.readyState = 0; Socket.current = this; }
  opened() { this.readyState = 1; for (const fn of this.listeners.open) fn(); }
  addEventListener(name, fn) { (this.listeners[name] ??= []).push(fn); }
  send(data) { this.sent.push(JSON.parse(data)); }
  async message(message) { for (const fn of this.listeners.message) await fn({ data: JSON.stringify(message) }); }
 }
 const previous = { WebSocket: globalThis.WebSocket, location: globalThis.location, innerWidth: globalThis.innerWidth, innerHeight: globalThis.innerHeight };
 Object.assign(globalThis, { WebSocket: Socket, location: { protocol: "http:", host: "localhost", search: "" }, innerWidth: 800, innerHeight: 600 });
 try {
  const channel = connect("fixture", "tab-local"), socket = Socket.current;
  socket.opened();
  const document = { nodes: { a: { component: "number", data: {} }, b: { component: "number", data: {} } }, edges: { e: { from: { node: "a", output: "value" }, to: { node: "b", input: "value" } } }, ties: { t: { x: 0, y: 0 } } };
  await socket.message({ type: "document", document });
  await socket.message({ type: "view", view: { selection: { nodes: ["a", "b"], edges: ["e"], ties: ["t"] }, pinned: { a: { x: 1, y: 2 } }, spotlight: "a" } });
  const rename = renameNode(channel.document(), "a", "renamed");
  await socket.message({ type: "transaction", entry: { ...rename, id: "remote-rename", author: "tab-other", position: 1 } });
  assert.deepEqual(channel.view().selection.nodes, ["renamed", "b"]);
  assert.ok(channel.view().pinned.renamed);
  const removed = ["nodes", "edges", "ties"].map((kind) => ({ type: "remove", path: [kind, { nodes: "renamed", edges: "e", ties: "t" }[kind]] }));
  const restore = removed.map(({ path }) => ({ type: "insert", path, value: channel.document()[path[0]][path[1]] }));
  await socket.message({ type: "transaction", entry: { id: "remote-delete", author: "tab-other", position: 2, operations: removed } });
  assert.deepEqual(channel.view().selection, { nodes: ["b"], edges: [], ties: [] });
  await socket.message({ type: "transaction", entry: { id: "remote-undo", author: "tab-other", position: 3, operations: restore } });
  assert.deepEqual(channel.view().selection, { nodes: ["b"], edges: [], ties: [] }, "undo elsewhere does not reselect removed ids");
  channel.setView({ ...channel.view(), selection: { nodes: ["b"], edges: [], ties: [] } });
  channel.transact("delete local", [{ type: "remove", path: ["nodes", "b"] }]);
  const own = socket.sent.at(-1).transaction;
  await socket.message({ type: "transaction", entry: { ...own, position: 4 } });
  assert.deepEqual(channel.view().selection.nodes, ["b"], "local lifecycle is not indiscriminately pruned");
  await socket.message({ type: "transaction", entry: { id: "unrelated", author: "tab-other", position: 5, operations: [{ type: "set", path: ["nodes", "renamed", "component"], value: "circle" }] } });
  assert.deepEqual(channel.view().selection.nodes, ["b"], "unrelated remote edits preserve local undo selection");
  await socket.message({ type: "transaction", entry: { id: "local-undo", author: "tab-local", position: 6, operations: [{ type: "insert", path: ["nodes", "b"], value: document.nodes.b }] } });
  assert.deepEqual(channel.view().selection.nodes, ["b"]);
  assert.ok(channel.document().nodes.b);
  // Let the coalesced view send settle before restoring its global socket fixture.
  await new Promise((resolve) => setTimeout(resolve, 220));
 } finally { Object.assign(globalThis, previous); }
});

test("channel reconnects after close, drops pending transactions, keeps and resends its view", async () => {
 class Socket {
  static OPEN = 1;
  static all = [];
  constructor() { this.listeners = {}; this.sent = []; this.readyState = 0; Socket.all.push(this); }
  addEventListener(name, fn) { (this.listeners[name] ??= []).push(fn); }
  send(data) { this.sent.push(JSON.parse(data)); }
  opened() { this.readyState = 1; for (const fn of this.listeners.open) fn(); }
  closed() { this.readyState = 3; for (const fn of this.listeners.close) fn(); }
  async message(message) { for (const fn of this.listeners.message) await fn({ data: JSON.stringify(message), target: this }); }
 }
 const previous = { WebSocket: globalThis.WebSocket, location: globalThis.location, innerWidth: globalThis.innerWidth, innerHeight: globalThis.innerHeight };
 Object.assign(globalThis, { WebSocket: Socket, location: { protocol: "http:", host: "localhost", search: "" }, innerWidth: 800, innerHeight: 600 });
 try {
  const channel = connect("fixture", "tab-local");
  const first = Socket.all[0];
  first.opened();
  const document = { nodes: { a: { component: "number", data: {} } }, edges: {}, ties: {} };
  await first.message({ type: "document", document });
  await first.message({ type: "view", view: { selection: { nodes: ["a"], edges: [], ties: [] } } });
  channel.transact("add b", [{ type: "insert", path: ["nodes", "b"], value: { component: "number", data: {} } }]);
  assert.ok(channel.document().nodes.b, "shown optimistically");

  first.closed();
  assert.equal(channel.connected(), false);
  channel.transact("add c", [{ type: "insert", path: ["nodes", "c"], value: { component: "number", data: {} } }]);
  assert.equal(channel.document().nodes.c, undefined, "edits while disconnected are refused");

  await new Promise((resolve) => setTimeout(resolve, 550));
  assert.equal(Socket.all.length, 2, "a new socket is opened after the backoff");
  const second = Socket.all[1];
  second.opened();
  assert.equal(channel.connected(), true);
  assert.equal(second.sent[0].type, "subscribe");
  assert.equal(second.sent[0].viewer, "tab-local");
  await second.message({ type: "document", document });
  assert.equal(channel.document().nodes.b, undefined, "pending transaction dropped");
  await second.message({ type: "view", view: null });
  assert.deepEqual(channel.view().selection.nodes, ["a"], "local view kept over the server's");
  assert.deepEqual(second.sent.at(-1), { type: "view", view: channel.view() }, "and sent back");
 } finally { Object.assign(globalThis, previous); }
});

// A socket whose close the test can drive, with the WebSocket, location and fetch globals of a page.
function pageWith({ fetch: fetchStub } = {}) {
 class Socket {
  static OPEN = 1;
  static all = [];
  constructor() { this.listeners = {}; this.sent = []; this.readyState = 0; Socket.all.push(this); }
  addEventListener(name, fn) { (this.listeners[name] ??= []).push(fn); }
  send() {}
  opened() { this.readyState = 1; for (const fn of this.listeners.open) fn(); }
  closed(code) { this.readyState = 3; for (const fn of this.listeners.close) fn({ code }); }
 }
 const names = ["WebSocket", "location", "innerWidth", "innerHeight", "fetch", "document"];
 const previous = Object.fromEntries(names.map((name) => [name, globalThis[name]]));
 const visibility = [];
 const fakeDocument = { hidden: false, addEventListener: (type, fn) => type === "visibilitychange" && visibility.push(fn) };
 Object.assign(globalThis, { WebSocket: Socket, location: { protocol: "http:", host: "localhost", search: "" }, innerWidth: 800, innerHeight: 600, document: fakeDocument, ...(fetchStub && { fetch: fetchStub }) });
 return { Socket, fakeDocument, show: () => visibility.forEach((fn) => fn()), restore: () => Object.assign(globalThis, previous) };
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("channel stops retrying when the server closes with 4404 or 4403, and says it was refused", async () => {
 for (const code of [4404, 4403]) {
  const page = pageWith();
  try {
   const channel = connect("fixture", "tab-local");
   page.Socket.all[0].opened();
   page.Socket.all[0].closed(code);
   assert.equal(channel.connected(), false);
   assert.equal(channel.refused(), true);
   await wait(700);
   assert.equal(page.Socket.all.length, 1, `no new socket after ${code}`);
  } finally { page.restore(); }
 }
});

test("channel stops when a socket never opened and the Document answers 404, and keeps trying when it answers 200", async () => {
 const asked = [];
 let status = 404;
 const page = pageWith({ fetch: async (url) => (asked.push(url), { status }) });
 try {
  const channel = connect("fixture", "tab-local");
  page.Socket.all[0].closed(1006);
  await wait(30);
  assert.deepEqual(asked, ["/api/documents/fixture/access"]);
  assert.equal(channel.refused(), true);
  await wait(700);
  assert.equal(page.Socket.all.length, 1);
 } finally { page.restore(); }
 status = 200;
 const again = pageWith({ fetch: async () => ({ status }) });
 try {
  const channel = connect("fixture", "tab-local");
  again.Socket.all[0].closed(1006);
  await wait(650);
  assert.equal(channel.refused(), false);
  assert.equal(again.Socket.all.length, 2, "an upgrade that failed for another reason is tried again");
 } finally { again.restore(); }
});

test("channel waits while the tab is hidden and tries at once when it is shown", async () => {
 const page = pageWith();
 try {
  const channel = connect("fixture", "tab-local");
  page.Socket.all[0].opened();
  page.fakeDocument.hidden = true;
  page.Socket.all[0].closed(1006);
  await wait(650);
  assert.equal(page.Socket.all.length, 1, "no retry while hidden");
  page.fakeDocument.hidden = false;
  page.show();
  assert.equal(page.Socket.all.length, 2, "tried at once when the tab is shown");
  assert.equal(channel.refused(), false);
 } finally { page.restore(); }
});

test("channel doubles its delay for each failed attempt, well past the old 5 s cap", async () => {
 const page = pageWith({ fetch: async () => ({ status: 200 }) });
 const timeouts = [];
 const real = globalThis.setTimeout;
 globalThis.setTimeout = (fn, ms, ...rest) => (timeouts.push(ms), real(fn, 0, ...rest));
 try {
  connect("fixture", "tab-local");
  for (let attempt = 0; attempt < 10; attempt++) {
   page.Socket.all.at(-1).closed(1006);
   await new Promise((resolve) => real(resolve, 5));
  }
  const delays = timeouts.filter((ms) => ms >= 500);
  assert.deepEqual(delays.slice(0, 9), [500, 1000, 2000, 4000, 8000, 16000, 32000, 60000, 60000]);
 } finally { globalThis.setTimeout = real; page.restore(); }
});
