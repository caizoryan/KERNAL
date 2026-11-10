import { test } from "node:test";
import assert from "node:assert/strict";
import { tieLayout, tieAtPoint, tieOnRoute, tieGestureHint } from "../core/ties.js";
test("Board Tie hit decisions use padded bars and the nearest route slot", () => {
 const layout = tieLayout({ ties: { t: { x: 50, y: 50 } }, edges: { e: { ties: ["t"] } }, ends: { e: { from: { x: 0, y: 0 }, to: { x: 100, y: 0 } } } });
 const tokens = { padding: 6, width: 4, pitch: 6 };
 assert.equal(tieAtPoint({ x: 50, y: 50 }, layout.ties, () => true, tokens), "t");
 assert.equal(tieAtPoint({ x: 50, y: 50 }, layout.ties, () => false, tokens), undefined);
 assert.equal(tieAtPoint({ x: 100, y: 100 }, layout.ties, () => true, tokens), undefined);
 assert.equal(tieOnRoute({ x: 52, y: 50 }, ["t"], layout.routes.e, tokens), "t");
 assert.equal(tieOnRoute({ x: 80, y: 80 }, ["t"], layout.routes.e, tokens), undefined);
});
test("Board Tie gesture hints distinguish bends, bundles, additions and already-tied Edges", () => {
 const edges = { a: { ties: ["t"] }, b: {} };
 assert.equal(tieGestureHint(null, null, edges), "");
 assert.equal(tieGestureHint({ edges: ["a"] }, null, edges), "add a bend");
 assert.equal(tieGestureHint({ edges: ["a", "b"] }, null, edges), "tie 2 edges");
 assert.equal(tieGestureHint({ edges: ["a"] }, "t", edges), "");
 assert.equal(tieGestureHint({ edges: ["a", "b"] }, "t", edges), "add 1 edge to tie");
});
