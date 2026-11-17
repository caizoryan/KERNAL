# 12: The selection holds only what exists, and acts only on what shows

**What to build:** Two rules that today are applied in some places and not others. First, ids of nodes, Edges and Ties that have left the Document are filtered each time the selection is read (`app/board.js:84`–`86`) but never removed from the stored View state, so a node another viewer deleted comes back selected when the delete is undone (perf audit selection finding 5). Remove them from the stored selection when they leave. Second, in tune mode only Frames and pinned nodes show, yet Backspace, group and ungroup act on every selected node, shown or not (finding 6; the delete was observed), while copy already filters by `shown` (`app/board.js:788`). Define once which selected nodes an action acts on, and use it for every action. Spec: `.scratch/overhaul/spec.md` (Phase 2 design, module 1).

**Blocked by:** 08, 11

**Status:** done (hand checks approved 2026-11-10)

Decided by the maintainer, 2026-11-09:

1. In tune mode, Backspace and the other actions act on nodes picked in the Outline (they are visibly selected there), but not on nodes hidden by Focus or the view level. "Acts on" means "shown on the Board or listed in the Outline".
2. A node, Edge or Tie deleted by another viewer is dropped from this viewer's stored selection, so undoing the delete does not reselect it.

- [x] A node, Edge or Tie that leaves the Document leaves the stored selection of this viewer; undoing the delete does not reselect it
- [x] A rename still carries the selection (ADR 0002), and deleting then undoing your own selection behaves as today
- [x] Delete, group, ungroup, copy, duplicate, pin, nudge and pass-through all take their nodes from one definition
- [x] The decided tune-mode behaviour, with a Node test
- [x] Checked by hand with two tabs: delete in one, undo, look at the other's selection

## Comments

2026-11-09: Not implemented in this stage. Remote deletion pruning, local undo and rename semantics, and the shared actionable selection remain open.

Phase 2 completion follow-up: the channel now prunes only ids removed by another viewer's confirmed transaction, after following any rename and batched with Document publication. Confirmed before/after Documents are exposed by `createOptimisticDocument.receive`, so pending local deletes/previews cannot be mistaken for remote removals. Local delete/undo behaviour is preserved; local and remote rename updates are atomic with the displayed Document (including rejected-rename rollback).

`actionableNodes` defines the shared selected-node list as Board-visible OR listed by the tune Outline. Board visibility includes Focus, Frames-only and previews-only hiding; tune sets Focus/level aside as before and Outline membership is independent of folded presentation. Delete, group, ungroup, copy, duplicate, pin, nudge and pass-through all consume that one memo. Swap/merge/connect commands also use it.

`test/channel-selection.test.js` exercises the real channel against a socket fixture (remote node/Edge/Tie removal and undo, rename, local deletion/echo/undo and unrelated remote edits). `test/board-layout.test.js` covers tune/Focus/view-level actions. `npm run test:board` uses two real tabs and actual handlers to test remote removal/undo and all eight named actions, including copying and deleting an Outline-selected non-Frame while excluding hidden nodes. Human two-tab sign-off remains open, not falsely marked manual.

Current automated acceptance: `npm test` **608 passed, 0 failed, 0 skipped**; `npm run test:board` passed the actual Chrome/two-tab handler checks with no page errors. `git diff --check` passed. Independent review and the explicitly unchecked human acceptance items remain open. Current measurements and limitations are consolidated in [../after-phase-2.md](../after-phase-2.md).
