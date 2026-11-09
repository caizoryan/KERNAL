# 11: Board layout: what shows and where

**What to build:** Where a node is and whether it shows is decided inside `Board()`: `shown` (`app/board.js:209`), `position` (`:231`), `port` (`:242`) and the Edge `layout` memo (`:255`). None of it is tested. The `layout` memo reads the Document, the results, every node's size, the level flags and, through `isPinned`, the whole view, so it re-lays-out every Edge on a pan step, on any node move and on every results change (perf audit finding 1). Move the decisions into a DOM-free module in `core/`: whether a node shows (pin, tune mode, Focus), its position (grid slot, the Board point under its pin, or its saved place), and its ports. Then make the Edge layout follow what moved: a node's ports depend on that node alone, an Edge's ends on its two nodes, and only Edges that pass through a Tie need the Tie layout. Spec: `.scratch/overhaul/spec.md` (Phase 2 design, module 3).

**Blocked by:** 07 (its profile says how much of the per-move cost is the Edge layout, which sets how far to go here), 08, 10

**Status:** needs-triage

- [ ] `shown`, `position` and `port` are pure functions with Node tests: pinned nodes, the Frames grid, tune mode, each Focus step, hidden port names
- [ ] A pan step recomputes no Edge route unless an end is on a pinned node
- [ ] Moving one node recomputes the routes of its own Edges, and of Edges sharing a Tie with them, and no others
- [ ] A results change that alters no node's ports recomputes no route
- [ ] `tokenNumber` (`app/board.js:1196`) is not called per layout run: design tokens are read once and again only when they can change
- [ ] Ties look and behave as before: slots, order, chains, the ⌥ gestures (`test/ties.test.js` passes unchanged; checked by hand)
- [ ] Per-move cost for a node drag and a pan on `wg-third-doorway` is recorded under Comments

## Comments
