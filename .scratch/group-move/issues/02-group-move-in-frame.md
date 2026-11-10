# 02: Group move in a Frame

**What to build:** Dragging the inside of any selected node's box in a Frame moves every selected node whose movable Handle is wired into that Frame, as one live preview and one Transaction. Nodes without `move` are skipped; wired fields stay put; grips still resize one node. ⇧ locks to the dominant axis for single and group drags. Spec: `.scratch/group-move/spec.md`.

**Blocked by:** 01

**Status:** resolved

- [x] Editor can preview and commit fields for several nodes as one gesture
- [x] Mount ctx lets a box hand its body drag to the Frame
- [x] Only selected nodes with Handles wired into this Frame move
- [x] A group drag is exactly one Log entry; undo restores all nodes
- [x] ⇧ axis lock works for one and many nodes
- [x] Pure combine helper (participants, offset, axis lock → operations) is tested
- [x] Verified in the browser on `speech-bubbles` with three bubbles selected

## Answer

- `core/handles.js`: `lockAxis`, `groupMoveFields(participants, dx, dy, { axisLock })`, `operationsFor(document, fieldsByNode, types)`; `drag` now passes the pointer event as a 4th arg to `fields`; `mountBox` body drag calls `ctx.moveSelection(event, ctx.dragging)` when present, else a solo drag (⇧ axis-locked); new `active()` option (path uses it to disable the body drag while point editing).
- `app/board.js`: `editor.editMany()` returns `(fieldsByNode, live)`; live previews, release commits one Transaction ("move <id>" / "move N nodes").
- `components/frame/frame-display.js`: `moveSelection` builds participants (selected, in this Frame's `handles()`, with `move`; origins from `editor.results()[node].inputs`) and runs `drag` with `groupMoveFields`; only passed in ctx when `editor.editMany` exists.
- Tests in `test/movable-handles.test.js`. Verified in browser on `speech-bubbles` (two bubbles, ⇧ lock, one log entry "move 2 nodes", undo restored).
