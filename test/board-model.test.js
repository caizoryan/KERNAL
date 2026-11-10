import { test } from "node:test";
import assert from "node:assert/strict";
import { createRoot, createSignal, createComputed } from "../vendor/solid/solid.js";
import { browserModule } from "./support/browser-module.js";
const { documentReaders } = await browserModule("app/readers.js");
const { boardModel } = await browserModule("app/board-model.js");

test("Board model: 50 pans do not notify node selection, Inspector, Outline, mode, pins or index", () => {
 createRoot((dispose) => {
  const [document, setDocument] = createSignal({ nodes: { a: { x: 0 } }, edges: {}, ties: {} });
  const [view, setView] = createSignal({ selection: { nodes: ["a"], edges: [], ties: [] } });
  const [results, setResults] = createSignal({ a: { outputs: { x: 1 } } });
  const model = boardModel({ view, read: documentReaders(document), results });
  const counts = {};
  for (const key of Object.keys(model)) createComputed(() => { model[key](); counts[key] = (counts[key] ?? 0) + 1; });
  for (let x = 1; x <= 50; x++) setView({ ...view(), pan: { x, y: 0 }, selection: { nodes: ["a"], edges: [], ties: [] } });
  assert.equal(counts.pan, 51);
  for (const key of Object.keys(model).filter((key) => key !== "pan")) assert.equal(counts[key], 1, key);
  setDocument({ ...document(), nodes: { a: { x: 50 } } });
  setResults({ a: { outputs: { x: 2 } } });
  assert.equal(counts.indexedEdges, 1, "moves and ordinary results preserve the shared index");
  setResults({ a: { broken: [{ edge: "e", input: "x", reason: "kind" }] } });
  assert.equal(counts.indexedEdges, 2);
  dispose();
 });
});
