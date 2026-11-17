# 06: The Board reads the Document by id

**What to build:** Stable identities (02) only help if readers can stop on them. The Board reads `document()` about 78 times through plain accessors, such as `node: () => document().nodes[id]` (`app/board.js:829`), so every reader re-runs whenever the root changes. Put memos between the Document and its readers: one each for the node, Edge, Tie and Cluster collections and their id lists, and one per node id, so a reader of node `b` does not re-run when node `a` moves. Keep this small: it is the thin edge of Phase 2 (the Board view model), not that work. The Edge layout memo (`app/board.js:255`) may still recompute every route when a node moves; that is for Phase 2 unless 07 shows it dominating. Spec: `.scratch/overhaul/spec.md` (Phase 1).

**Blocked by:** 02

**Status:** done (hand checks approved 2026-11-10)

- [x] During a node drag, only the dragged node's view and the Edge layer re-run; other nodes' views do not (check with a computation count, or a counter in a dev build)
- [x] The id lists keep their identity when no node, Edge, Tie or Cluster was added, removed or reordered
- [x] `app/inspector.js` and `app/outline.js` read through the same memos where they read single nodes
- [x] Nothing visible changes: selection, Focus, view levels, pinned nodes, tune mode, Spotlight, Ties and Clusters behave as before (checked by hand on `wg-third-doorway` and one small document)
- [x] Solid computations per drag move on `wg-third-doorway` are recorded under Comments, against the baseline from 01

## Comments

Built: `core/stable-list.js` (`sameList`, `stableList`, tested in `test/stable-list.test.js`) and `app/readers.js` (`documentReaders(document)`): memos for the nodes/edges/ties/clusters collections and their id lists (custom `sameList` equals), and `node(id)`, `edge(id)`, `tie(id)`, `cluster(id)`, one memo per id made in its own `createRoot`. Checked in plain Node against `vendor/solid`: editing node `a` re-ran only readers of `a`, not `b` or the id list. `app/board.js` switched about 45 of its 76 `document()` reads; the Inspector reads single nodes/edges through the Board's readers (`readers` prop). Outline reads only through `outline(document(), ...)`, which takes the whole Document, so it is unchanged. Left on `document()`: edit builders (`core/edits.js` take the Document), `portsOf` (calls `functionPorts`, which reads the Document), `focusSet`, `openingPan`, snapshots (`before = document()`). Not done: the by-hand check, the drag computation counts (waiting on the profiling harness), and so the first and last boxes stay unticked. Per-node `ports` still re-runs on any edit (Phase 2).

Follow-up: completed the remaining reader isolation. Selected-id lists are equality-checked memos, pins read nodes by id, Focus depends on node membership rather than node positions, each node's results/ports are memoized, and NodeView's component/data memos do not notify Displays on a position-only change. Ordinary ports no longer read the entire Document; function calls still observe declarations, with port-list equality stopping unchanged labels from propagating. Per-id roots are disposed when the owning Board is disposed. Fixed the earlier `Object.valuesread.clusters()` typo, which prevented Board startup.

Validation: `npm test` passes (579 tests), including two new `test/document-readers.test.js` tests for 50 position updates, stable lists, caller cleanup, deletion/reinsertion and Board disposal. A dev-counter pass on all three Documents records exactly 50 class and 50 style binding runs for the dragged node, zero for unrelated nodes. This establishes node DOM-binding isolation, not that all intermediate collection memos are O(1).

Clean timing pass (Board counters off): `wg-third-doorway` has **2,482 Solid runs per drag move**, versus **13,211** in ticket 01's baseline (81% fewer). Drag median is **10.3 ms**, versus 26.3 ms in that baseline; the Phase 1 target is not yet met. Full results and refreshed baseline comparison: [../after-phase-1.md](../after-phase-1.md).

Implementation/profiling are complete; the remaining unticked visual-behaviour acceptance check requires a human. Use [../manual-testing.md](../manual-testing.md), especially section 06. No manual sign-off is claimed.
