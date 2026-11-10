# 03: Nudge with arrow keys

**What to build:** In normal mode, arrow keys move every selected node with a movable Handle wired into any Frame by 1 point (10 with ⇧). A run of presses is one live preview committed as one Transaction after the keys go quiet. View mode keeps its arrow behaviour. Spec: `.scratch/group-move/spec.md`.

**Blocked by:** 01, 02 (reuses the combine helper and multi-node edit)

**Status:** resolved

- [x] Arrows nudge in normal mode only; view mode unchanged
- [x] Ignored while typing in a field or when a focused Display handles arrows
- [x] A node wired into several Frames moves once
- [x] Holding an arrow produces one Log entry
- [x] Verified in the browser

## Answer

- `core/handles.js`: `nudgeParticipants(results, selection)` (scans every result's `outputs.handles`, selected nodes only, de-duplicated by node, needs `handle.move`; origin = `results[node].inputs`, `wired` = `results[node].wired`) and `nudgeStep(key, shift)` (1 / 10 points, null for other keys).
- `app/board.js`: `editMany(name)` takes an optional Transaction name (group move unchanged). `nudge(event)` runs inside `onKeyDown` after the typing check, normal mode only, no ⌘/Ctrl/Alt: a run captures participants once, accumulates dx/dy, previews via `groupMoveFields` and commits one "nudge" Transaction 450 ms after the last press. A memo of mode + selection (a string, so previews don't retrigger it) commits any pending run first. preventDefault only when a nudge happened.
- Ignored: typing in input/textarea/select/contenteditable, `event.defaultPrevented`, a target inside `.node-content` (Displays that handle arrows stop propagation anyway).
- Tests in `test/movable-handles.test.js` (`nudgeStep`; two Frames, non-movable skipped, unselected skipped).
- Verified in the browser on `speech-bubbles`: three quick → plus one ⇧↓ gave exactly one "nudge" entry (+3, +10 on both selected bubbles); view mode arrows added no entry; undone and positions match the start. Press-by-press fast-key repeats were synthetic KeyboardEvents, not real hardware.
