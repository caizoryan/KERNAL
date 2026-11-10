# Spec: Group move and nudge

Status: resolved

Read first: `GLOSSARY.md` (Handle, Group move, Nudge, Frame, Mode, Transaction), `docs/adr/0008-handles-are-closures-sent-over-edges.md`, `docs/adr/0012-movable-handles-say-how-their-node-moves.md`.

## Problem Statement

A Frame already lets you ⇧-click several nodes into the selection, and every selected node's Handle mounts its own box. But dragging one box moves only that node, and each drag is its own Transaction. There is no way to move a composition (say three speech bubbles and the overlap they make) together, and no keyboard nudging at all.

## Solution

1. **Movable Handles.** A Handle may offer `move(origin, dx, dy, wired) → fields`: pure, callable unmounted, leaving out wired fields and returning `{}` when nothing can move. The Handles built on `boxHandle`, `circle`, `path` and the other `movedFields` users gain it, and their own box drags go through it.
2. **Group move.** Dragging the inside of any selected node's box in a Frame moves every selected node whose movable Handle is wired into *that* Frame, by the same offset. Each moves as far as its unwired fields allow; a node with no movable Handle (an `intersections` node) is skipped; nothing ever blocks the drag. Live while dragging (one combined preview), one Transaction on release. Grips still resize only their own node. Holding ⇧ keeps the move horizontal or vertical (whichever of dx/dy is larger), for single and group drags alike.
3. **Nudge.** In normal mode (S), an arrow key moves every selected node with a movable Handle wired into *any* Frame by 1 point, 10 with ⇧. A run of presses (held key or quick taps) previews live and lands as one Transaction once the keys go quiet. In view mode (V) arrows keep their current meaning and never nudge.

## User Stories

1. As a designer, I want to ⇧-click three bubbles in a Frame and drag any of them, so that all three move together.
2. As a designer, I want a group move to be one undo step, so that undo puts the whole composition back.
3. As a designer, I want a selected node whose `x` is wired to still move vertically in a group move, and one with no movable Handle to stay put, so that the drag never refuses.
4. As a designer, I want a node selected on the Board but not wired into this Frame to be left alone by a drag here, so that a Frame only edits what's wired into it.
5. As a designer, I want resizing one box in a multi-selection to resize only that node, so that grips stay predictable.
6. As a designer, I want ⇧ while dragging to lock the move to one axis.
7. As a designer, I want arrow keys in normal mode to nudge the selection by a point (ten with ⇧), so that I can place things precisely.
8. As a designer, I want holding an arrow key to be one undo step, not one per repeat.
9. As a designer, I want arrows in view mode to keep moving the view grid's cursor, never my nodes.
10. As a component author, I want to add movability to my Handle by writing one pure function, so that my component joins group moves and nudges without touching the Frame.

## Implementation Decisions

- `move` lives on the Handle object beside `hit` and `mount` (ADR 0012). `wired` is passed in because a Handle learns it only from the evaluation result, not its Transform.
- `boxHandle`'s, `circle`'s and `path`'s mounted boxes call `handle.move` instead of their inline `movedFields`, so single and group moves share one path. `path` keeps returning `{}` while point editing.
- The Board's live preview holds one gesture's operations (`app/channel.js`), so the Frame collects every participant's fields into one operation list, previews it, and commits it once. Per-node `editFor` edits are not used for group moves. The editor therefore needs a way to preview/commit operations across several nodes (e.g. an `editMany(fieldsByNode, live)` next to `editFor`).
- The mounted box needs to hand its body drag to the Frame: the mount ctx gains something like `moveSelection(event)` that starts the group move (with ⇧ axis lock), falling back to the Handle's own `move` when it is the only participant.
- `origin` for every participant is its resolved inputs at drag start, so a drag is relative to where each node began.
- Nudge is a Board key handler, normal mode only, ignored when focus is in a text field, a Control, or a focused Display that uses arrows itself (fold lines, tiny-stroke, wg-person). It finds movable Handles through the Frames' `handles` outputs in the current results; a node wired into several Frames moves once.
- Nudge coalesces: presses extend one live preview; it commits after a short quiet period (and on key up of the last held key), named e.g. "nudge".

## Testing Decisions

- Pure: `move` of `boxHandle`, `circle`, `path` and `speech-bubble` with and without wired fields (node `--test`).
- Pure: the combine step (participants × offset × axis lock → one operation list) as an exported helper, tested without a DOM.
- Browser: `npm run test:browser`-style check or a manual run that a group drag across three bubbles produces exactly one Log entry, and that a held arrow produces one.

## Out of Scope

- A shared selection box with grips that scale every node (needs a `scale` verb; ADR 0012 Consequences).
- Snapping to other nodes or a grid.
- Marquee selection inside a Frame.
- Alt-drag to move only the grabbed node.
