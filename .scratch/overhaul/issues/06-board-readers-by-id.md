# 06: The Board reads the Document by id

**What to build:** Stable identities (02) only help if readers can stop on them. The Board reads `document()` about 78 times through plain accessors, such as `node: () => document().nodes[id]` (`app/board.js:829`), so every reader re-runs whenever the root changes. Put memos between the Document and its readers: one each for the node, Edge, Tie and Cluster collections and their id lists, and one per node id, so a reader of node `b` does not re-run when node `a` moves. Keep this small: it is the thin edge of Phase 2 (the Board view model), not that work. The Edge layout memo (`app/board.js:255`) may still recompute every route when a node moves; that is for Phase 2 unless 07 shows it dominating. Spec: `.scratch/overhaul/spec.md` (Phase 1).

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] During a node drag, only the dragged node's view and the Edge layer re-run; other nodes' views do not (check with a computation count, or a counter in a dev build)
- [ ] The id lists keep their identity when no node, Edge, Tie or Cluster was added, removed or reordered
- [ ] `app/inspector.js` and `app/outline.js` read through the same memos where they read single nodes
- [ ] Nothing visible changes: selection, Focus, view levels, pinned nodes, tune mode, Spotlight, Ties and Clusters behave as before (checked by hand on `wg-third-doorway` and one small document)
- [ ] Solid computations per drag move on `wg-third-doorway` are recorded under Comments, against the baseline from 01

## Comments
