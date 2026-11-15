import { test } from "node:test";
import assert from "node:assert/strict";
import * as step from "../core/view-state.js";

test("named View transitions preserve unrelated parts and never mutate their input", () => {
 const view = { ...step.DEFAULT_VIEW, pinned: { a: { x: 3, y: 4 } }, nodes: { a: { scale: 1 } }, mode: "normal", outline: { groupBy: "component" } };
 const before = structuredClone(view);
 const cases = [
  [step.panView, [{ x: 2, y: 3 }], "pan", { x: 2, y: 3 }],
  [step.selectView, [{ nodes: ["a"] }], "selection", { nodes: ["a"], edges: [], ties: [] }],
  [step.pickView, [{ edges: ["e"] }], "selection", { nodes: [], edges: ["e"], ties: [] }],
  [step.levelView, [2], "level", 2], [step.focusView, [3], "focus", 3],
  [step.spotlightView, ["f"], "spotlight", "f"], [step.lockSpotlightView, [false], "spotlightLocked", false],
  [step.panelsView, [{ inspector: true }], "panels", { palette: false, inspector: true }],
  [step.outlineView, [{ width: 240 }], "outline", { width: 240 }],
  [step.nodeView, ["b", { scale: 2 }], "nodes", { a: { scale: 1 }, b: { scale: 2 } }],
  [step.pinView, [{ b: { x: 9, y: 8 } }], "pinned", { a: { x: 3, y: 4 }, b: { x: 9, y: 8 } }],
  [step.unpinView, [["a"]], "pinned", {}],
 ];
 for (const [fn, args, key, expected] of cases) {
  const next = fn(view, ...args);
  assert.deepEqual(next[key], expected, fn.name);
  for (const field of Object.keys(view).filter((field) => field !== key)) assert.equal(next[field], view[field], `${fn.name}: ${field}`);
 }
 assert.deepEqual(view, before);
 const tune = step.modeView(view, "tune");
 assert.deepEqual(tune.panels, { palette: false, inspector: true });
 assert.equal(step.modeView({ ...tune, panels: view.panels }, "tune").panels, view.panels, "reselecting tune does not reopen panels");
 assert.equal(step.modeView(tune, "view").panels, tune.panels);
 assert.equal(step.toggleSpotlightView({ ...view, spotlight: "f" }, "f").spotlight, null);
 assert.equal(step.spotlightSelectionView(view, ["a", "f"], (id) => id === "f").spotlight, "f");
 assert.equal(step.spotlightSelectionView({ ...view, spotlight: "f" }, [], () => true).spotlight, null);
 assert.deepEqual(step.resetView({ ...view, zoom: 2 }).pan, { x: 0, y: 0 });
 assert.equal(step.resetView({ ...view, zoom: 2 }).zoom, 1);
});

test("zoomView clamps zoom while keeping the Board point stationary on screen", () => {
 const view = { pan: { x: 20, y: -30 }, zoom: 2 }, point = { x: 7, y: 11 };
 for (const target of [0, 1, 3, 9]) {
  const next = step.zoomView(view, point, target);
  assert.ok(Math.abs(next.pan.x + point.x * next.zoom - (view.pan.x + point.x * view.zoom)) < 1e-10);
  assert.ok(Math.abs(next.pan.y + point.y * next.zoom - (view.pan.y + point.y * view.zoom)) < 1e-10);
  assert.ok(next.zoom >= 0.1 && next.zoom <= 4);
 }
});

test("pickIntent: Board release narrows, dragging keeps all, pinned and Tie picks use the same lifecycle", () => {
 const selection = { nodes: ["a", "b"], edges: ["e"], ties: ["t", "u"] };
 for (const picked of [{ nodes: ["a"] }, { ties: ["t"] }]) {
  const intent = step.pickIntent(selection, picked, { defer: true });
  assert.equal(intent.press, selection, "pointerdown retains movement participants");
  assert.deepEqual(intent.release, step.pickSelection(selection, picked), "only a click applies the release selection");
 }
 assert.deepEqual(step.pickIntent(selection, {}, { shiftKey: true }).press, selection);
 assert.deepEqual(step.pickIntent(selection, { nodes: ["c"] }, { shiftKey: true, region: true }).press, { ...selection, nodes: ["a", "b", "c"] });
 for (const modifiers of [{ shiftKey: true }, { metaKey: true }, { ctrlKey: true }]) assert.deepEqual(step.pickIntent(selection, { nodes: ["a"] }, { surface: "outline", ...modifiers }).press, { ...selection, nodes: ["b"] });
 assert.deepEqual(step.pickIntent(selection, { nodes: ["c"] }, { surface: "frame", shiftKey: true }).press, { ...selection, nodes: ["a", "b", "c"] });
});

test("central pick intent preserves legacy Edge/Tie picks and Title modifier precedence", () => {
 const selection = { nodes: ["a", "b"], edges: ["e"], ties: ["t"] };
 assert.deepEqual(step.pickIntent(selection, { edges: ["new"] }, { surface: "edge" }).press, { nodes: ["a", "b"], edges: ["new"], ties: [] });
 assert.deepEqual(step.pickIntent(selection, { ties: ["t"] }, { surface: "tie", defer: true }).press, selection);
 assert.equal(step.pickIntent(selection, { ties: ["t"] }, { surface: "tie", defer: true }).release, null);
 assert.deepEqual(step.pickIntent(selection, { ties: ["t"] }, { surface: "tie", shiftKey: true }).press, { ...selection, ties: [] });
 const shiftedCommand = step.pickIntent(selection, { nodes: ["a"] }, { surface: "title", shiftKey: true, metaKey: true, defer: true });
 assert.equal(shiftedCommand.action, null);
 assert.equal(shiftedCommand.move, false);
 assert.deepEqual(shiftedCommand.press.nodes, ["b"]);
 assert.equal(step.pickIntent(selection, { nodes: ["a"] }, { surface: "title", metaKey: true }).action, "pass-through");
 assert.equal(step.pickIntent(selection, { nodes: ["a"] }, { surface: "title", altKey: true }).action, "duplicate");
});

test("deferred title release only narrows the selection captured at press", () => {
 const selection = { nodes: ["a", "b"], edges: [], ties: [] };
 const picked = step.pickIntent(selection, { nodes: ["a"] }, { surface: "title", defer: true });
 assert.deepEqual(step.deferredPickSelection(picked, selection, selection), { nodes: ["a"], edges: [], ties: [] });
 for (const current of [
  { ...selection, nodes: ["renamed", "b"] },
  { ...selection, nodes: ["b"] },
  { ...selection, nodes: ["c"] },
  { ...selection, nodes: ["a", "b"] },
 ]) assert.equal(step.deferredPickSelection(picked, selection, current), null, "changed selection invalidates narrowing, even if later restored");
});

test("pickIntent: a title press with ⌥ duplicates, with ⌥⌘ duplicates without connections", () => {
 const selection = { nodes: ["a"], edges: [], ties: [] };
 assert.equal(step.pickIntent(selection, { nodes: ["a"] }, { surface: "title", altKey: true, defer: true }).action, "duplicate");
 assert.equal(step.pickIntent(selection, { nodes: ["a"] }, { surface: "title", altKey: true, metaKey: true, defer: true }).action, "duplicate-unconnected");
 assert.equal(step.pickIntent(selection, { nodes: ["a"] }, { surface: "title", altKey: true, ctrlKey: true, defer: true }).action, "duplicate-unconnected");
 assert.equal(step.pickIntent(selection, { nodes: ["a"] }, { surface: "title", metaKey: true, defer: true }).action, "pass-through");
 assert.equal(step.pickIntent(selection, { nodes: ["a"] }, { surface: "title", altKey: true, shiftKey: true, defer: true }).action, null, "⇧ toggles the selection");
 assert.equal(step.pickIntent(selection, { nodes: ["a"] }, { surface: "board", altKey: true, metaKey: true }).action, null);
});
