# 03: Editing keyframes on the timeline

**What to build:** Editing keys in the Display: drag a diamond to change its time (snapping to whole frames when the Clock steps in frames) and, on the curve, its value; double-click a row to add a key valued at what the track outputs there; a Key button adds one at the playhead; choose a key's easing from a menu; delete the selected key with ⌫ without reaching the Board's delete. Every gesture is live while dragging and one Transaction on release. Spec: `.scratch/keyframe-editor/spec.md`.

**Blocked by:** 02

**Status:** resolved

- [x] Dragging a key previews live and commits one Transaction; undo restores it
- [x] Added keys take the track's current value at that time, so the output doesn't jump
- [x] Keys snap to frames in "frames" step
- [x] The curve's value range holds still during a drag and refits on release
- [x] ⌫ deletes the selected key, not the node
- [x] Easing changes show at once in the curve and the output

## Comments

- With the timeline focused, ⌫/Delete never reaches the Board's delete, even with no key selected. Cancelling a drag (pointercancel) commits it like a release. Verified in the browser: drag is one `set tracks` transaction, ⌫ deletes the key and leaves the node.
