import { test } from "node:test";
import assert from "node:assert/strict";
import { createRoot, createSignal, createComputed } from "../vendor/solid/solid.js";
import { browserModule } from "./support/browser-module.js";
import { tieLayout } from "../core/ties.js";
const { documentReaders } = await browserModule("app/readers.js");
const { boardRoutes } = await browserModule("app/board-routes.js");
const edge = (a, b, ties) => ({ from: { node: a, output: "out" }, to: { node: b, input: "in" }, ...(ties && { ties }) });

test("Board routing: reactive invalidation is limited to incident edges and their chained Ties", () => {
 createRoot((dispose) => {
  const nodes = Object.fromEntries(["a", "b", "c", "d", "e", "f"].map((id, i) => [id, { component: "box", x: i * 100, y: 0 }]));
  const [document, setDocument] = createSignal({ nodes, edges: { ab: edge("a", "b", ["t"]), cd: edge("c", "d", ["t", "u"]), ef: edge("e", "f"), de: edge("d", "e", ["u"]) }, ties: { t: { x: 100, y: 50 }, u: { x: 300, y: 50 } } });
  const [results, setResults] = createSignal({});
  const [view, setView] = createSignal({ pan: { x: 0, y: 0 }, zoom: 1 });
  const [pinned, setPinned] = createSignal({});
  const counts = {}, notifications = {};
  const read = documentReaders(document);
  const routes = boardRoutes({ read, results, components: { box: { inputs: { in: {} }, outputs: { out: {} } } }, size: () => ({ width: 80, height: 60 }), pin: (id) => pinned()[id], grid: () => null, geometry: view, noPortNames: () => false, pitch: () => 6, onRoute: (id) => counts[id] = (counts[id] ?? 0) + 1 });
  for (const id of Object.keys(document().edges)) createComputed(() => { routes.route(id); notifications[id] = (notifications[id] ?? 0) + 1; });
  const original = { ...counts };
  setView({ pan: { x: 10, y: 20 }, zoom: 1 });
  assert.deepEqual(counts, original, "unpinned pan routes nothing");
  setResults({ a: { outputs: { out: 123 } } });
  assert.deepEqual(counts, original, "value-only Results route nothing");
  setDocument({ ...document(), nodes: { ...nodes, a: { ...nodes.a, x: 5 } } });
  assert.deepEqual(counts, { ab: 2, cd: 2, de: 2, ef: 1 });
  assert.equal(notifications.ef, 1, "unrelated Edge render binding stays quiet");
  setPinned({ f: { x: 500, y: 0 } });
  const beforePan = { ...counts };
  setView({ pan: { x: 20, y: 20 }, zoom: 1 });
  assert.deepEqual(counts, { ...beforePan, ef: beforePan.ef + 1 }, "pinned pan routes only its component");
  setDocument({ ...document(), ties: { ...document().ties, t: { x: 150, y: 70 } } });
  assert.equal(counts.ab, beforePan.ab + 1);
  assert.equal(counts.ef, beforePan.ef + 1);
  const ends = Object.fromEntries(Object.entries(document().edges).map(([id, e]) => [id, { from: routes.port(e.from.node, "output", "out"), to: routes.port(e.to.node, "input", "in") }]));
  const whole = tieLayout({ edges: document().edges, ties: document().ties, ends });
  assert.deepEqual(routes.all(), whole, "partitioned routing preserves whole-graph slot order and chains");
  dispose();
 });
});

test("routing topology: adding/removing a chained Tie and cyclic Tie ordering match whole layout", () => {
 createRoot((dispose) => {
  const nodes = Object.fromEntries(["a", "b", "c", "d"].map((id, i) => [id, { component: "box", x: 100 * i, y: 20 * i }]));
  const [document, setDocument] = createSignal({ nodes, edges: { ab: edge("a", "b", ["t", "u"]), cd: edge("c", "d", ["u", "t"]) }, ties: { t: { x: 50, y: 100 }, u: { x: 200, y: 100 } } });
  const read = documentReaders(document);
  const routes = boardRoutes({ read, results: () => ({}), components: { box: { inputs: { in: {} }, outputs: { out: {} } } }, size: () => ({ width: 80 }), pin: () => null, grid: () => null, geometry: () => ({ pan: { x: 0, y: 0 }, zoom: 1 }), noPortNames: () => false, pitch: () => 6 });
  const check = () => {
   const ends = Object.fromEntries(Object.entries(document().edges).map(([id, e]) => [id, { from: routes.port(e.from.node, "output", "out"), to: routes.port(e.to.node, "input", "in") }]));
   assert.deepEqual(routes.all(), tieLayout({ ...document(), ends }));
  };
  check();
  setDocument({ ...document(), ties: { t: document().ties.t }, edges: { ab: edge("a", "b", ["t"]), cd: edge("c", "d", ["t"]) } });
  check();
  assert.equal(routes.tie("u"), undefined);
  setDocument({ ...document(), edges: { ab: edge("a", "b") }, ties: {} });
  check();
  assert.deepEqual(routes.route("cd"), []);
  assert.deepEqual(routes.tieIds(), []);
  dispose();
 });
});
