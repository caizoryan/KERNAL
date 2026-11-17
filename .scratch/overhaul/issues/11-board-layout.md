# 11: Board layout: what shows and where

**What to build:** Where a node is and whether it shows is decided inside `Board()`: `shown` (`app/board.js:209`), `position` (`:231`), `port` (`:242`) and the Edge `layout` memo (`:255`). None of it is tested. The `layout` memo reads the Document, the results, every node's size, the level flags and, through `isPinned`, the whole view, so it re-lays-out every Edge on a pan step, on any node move and on every results change (perf audit finding 1). Move the decisions into a DOM-free module in `core/`: whether a node shows (pin, tune mode, Focus), its position (grid slot, the Board point under its pin, or its saved place), and its ports. Then make the Edge layout follow what moved: a node's ports depend on that node alone, an Edge's ends on its two nodes, and only Edges that pass through a Tie need the Tie layout. Spec: `.scratch/overhaul/spec.md` (Phase 2 design, module 3).

**Blocked by:** 07 (its profile says how much of the per-move cost is the Edge layout, which sets how far to go here), 08, 10

**Status:** done (hand checks approved 2026-11-10)

- [x] `shown`, `position` and `port` are pure functions with Node tests: pinned nodes, the Frames grid, tune mode, each Focus step, hidden port names
- [x] A pan step recomputes no Edge route unless an end is on a pinned node
- [x] Moving one node recomputes the routes of its own Edges, and of Edges sharing a Tie with them, and no others
- [x] A results change that alters no node's ports recomputes no route
- [x] `tokenNumber` (`app/board.js:1196`) is not called per layout run: design tokens are read once and again only when they can change
- [x] Ties look and behave as before: slots, order, chains, the ⌥ gestures (`test/ties.test.js` passes unchanged; checked by hand)
- [x] Per-move cost for a node drag and a pan on `wg-third-doorway` is recorded under Comments

## Comments

2026-11-09: Partial implementation only. `core/board-layout.js` extracts the visibility, position and port geometry decisions; `test/board-layout.test.js` covers pins, grid, tune, Focus results and port offsets. The existing whole-Board layout memo still routes all Edges and reads tokens on each run: reactive route-isolation criteria are not met or tested. Ties have not been checked by hand. Targeted Node tests (including unchanged `test/ties.test.js`): 24 passed; full `npm test`: 583 passed.

A single non-concurrent `npm run profile -- wg-third-doorway --out /tmp/local-publisher-ticket11-profile` run, on disposable document copies with Apple M5 / ANGLE Metal, measured node drag 9.4 / 10.3 / 11.3 ms and pan 9.8 / 10.5 / 24.8 ms (median / p95 / max), 2,485 and 2,048 Solid runs per move respectively. Raw results: `/tmp/local-publisher-ticket11-profile/results-run.json`. This measures the partial implementation, not incremental routing; timing drift and the lack of a same-session before run preclude an improvement claim. The profile preceded a subsequent change preserving short-circuit visibility dependencies.

Phase 2 completion follow-up: `app/board-routes.js` now uses equality-checked per-node port geometry and routes each Tie-connected component independently (an untied Edge is its own component). A node move reaches only its incident Edges and transitively Tie-dependent routes; normal pan reaches none, pinned pan reaches its pinned endpoints' components, and value-only Results reach no routes. Tie chains/cycles must be solved together because later slots depend on earlier slots. Per-route/per-Tie accessors isolate Edge/Tie rendering from the aggregate layout. `app/tie-tokens.js` caches design tokens, refreshing on root theme attributes or stylesheet load, with equality cut-off.

`test/board-routes.test.js` exercises actual Solid invalidation counters, unaffected Edge render bindings, pinned pan, value-only Results, Tie moves, topology removal and cyclic/chained Tie conformance with unchanged whole-graph `tieLayout`. `test/tie-tokens.test.js` verifies cached reads and invalidation. `test/ties.test.js` remains unchanged and passes. Human visual/Alt-gesture acceptance is still open.

Final disposable-copy big-Document node drag **6.6 / 7.5 / 8.4 ms**, pan **6.7 / 7.9 / 20.8 ms** (median / p95 / max); **425 / 21 computations per move**. A fresh same-session `02ccdbd` archive measured drag 9.9 / 11.1 / 13.0 and pan 13.1 / 16.6 / 27.3 ms, 2,482 / 3,789 computations. See [../after-phase-2.md](../after-phase-2.md) for artifacts and limitations.

Current automated acceptance: `npm test` **608 passed, 0 failed, 0 skipped**; `npm run test:board` passed the actual Chrome/two-tab handler checks with no page errors. `git diff --check` passed. Independent review and the explicitly unchecked human acceptance items remain open. Current measurements and limitations are consolidated in [../after-phase-2.md](../after-phase-2.md).
