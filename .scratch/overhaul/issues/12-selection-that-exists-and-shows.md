# 12: The selection holds only what exists, and acts only on what shows

**What to build:** Two rules that today are applied in some places and not others. First, ids of nodes, Edges and Ties that have left the Document are filtered each time the selection is read (`app/board.js:84`–`86`) but never removed from the stored View state, so a node another viewer deleted comes back selected when the delete is undone (perf audit selection finding 5). Remove them from the stored selection when they leave. Second, in tune mode only Frames and pinned nodes show, yet Backspace, group and ungroup act on every selected node, shown or not (finding 6; the delete was observed), while copy already filters by `shown` (`app/board.js:788`). Define once which selected nodes an action acts on, and use it for every action. Spec: `.scratch/overhaul/spec.md` (Phase 2 design, module 1).

**Blocked by:** 08, 11

**Status:** ready-for-agent

Decided by the maintainer, 2026-11-09:

1. In tune mode, Backspace and the other actions act on nodes picked in the Outline (they are visibly selected there), but not on nodes hidden by Focus or the view level. "Acts on" means "shown on the Board or listed in the Outline".
2. A node, Edge or Tie deleted by another viewer is dropped from this viewer's stored selection, so undoing the delete does not reselect it.

- [ ] A node, Edge or Tie that leaves the Document leaves the stored selection of this viewer; undoing the delete does not reselect it
- [ ] A rename still carries the selection (ADR 0002), and deleting then undoing your own selection behaves as today
- [ ] Delete, group, ungroup, copy, duplicate, pin, nudge and pass-through all take their nodes from one definition
- [ ] The decided tune-mode behaviour, with a Node test
- [ ] Checked by hand with two tabs: delete in one, undo, look at the other's selection

## Comments
