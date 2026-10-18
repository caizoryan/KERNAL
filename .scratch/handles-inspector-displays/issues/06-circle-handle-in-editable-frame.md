# 06: Circle Handle in an editable Frame (tracer)

**What to build:** The thinnest end-to-end Handle. A new `handle` output kind: circle outputs a Handle, a closure (ADR 0008) that the Frame mounts with `edit(fields, live)` for its node, its data, its wired fields and helpers converting client pixels to the Frame's points (accounting for Board zoom). Frame gains a collected `handle` input and becomes editable when one is wired; there is no separate EditorFrame component. Clicking a circle's marks in the Frame hit-tests the Handles (topmost first) and selects that node in the shared View state selection (⇧ click toggles; empty space clears). Only selected nodes' Handles mount. The circle's bounding box drags `x`/`y`, live while dragging and one Transaction on release; a wired axis stays locked. Handles never appear in the Frame's marks output or exports. Spec: `.scratch/handles-inspector-displays/spec.md`.

**Blocked by:** 01

**Status:** resolved

- [x] A circle's `handle` output can be wired into a Frame's `handle` input
- [x] Clicking the circle in the Frame selects it on the Board too; clicking empty Frame space clears the selection
- [x] The selected circle's bounding box appears over its marks, positioned correctly at any Board zoom
- [x] Dragging the box moves the circle live and is one undo step on release
- [x] With `x` wired, dragging only changes `y`
- [x] A Frame with no Handles wired behaves exactly as before; its marks output and SVG/PNG/JPEG exports never contain Handles
- [x] Node `--test` test: a Handle wired into a Frame reaches its result apart from its marks
- [x] Browser check: select by clicking in the Frame, drag the box, assert the circle's `x`/`y` and a single undo

## Answer

Implemented on branch `handles-inspector-displays`.
