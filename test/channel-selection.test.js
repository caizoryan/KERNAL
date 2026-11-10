import { test } from "node:test";
import assert from "node:assert/strict";
import { browserModule } from "./support/browser-module.js";
import { renameNode } from "../core/edits.js";
const { connect } = await browserModule("app/channel.js");

// Exercise the actual socket lifecycle, not a prune helper called by a test instead of the channel.
test("channel prunes remote node/Edge/Tie removals, preserves rename and local delete/undo", async () => {
 class Socket {
  static OPEN = 1;
  constructor() { this.listeners = {}; this.sent = []; Socket.current = this; }
  addEventListener(name, fn) { (this.listeners[name] ??= []).push(fn); }
  send(data) { this.sent.push(JSON.parse(data)); }
  async message(message) { for (const fn of this.listeners.message) await fn({ data: JSON.stringify(message) }); }
 }
 const previous = { WebSocket: globalThis.WebSocket, location: globalThis.location, innerWidth: globalThis.innerWidth, innerHeight: globalThis.innerHeight };
 Object.assign(globalThis, { WebSocket: Socket, location: { protocol: "http:", host: "localhost", search: "" }, innerWidth: 800, innerHeight: 600 });
 try {
  const channel = connect("fixture", "tab-local"), socket = Socket.current;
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
