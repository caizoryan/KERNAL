# 02: Read-only timeline Display

**What to build:** The keyframes Display: a ruler from 0 to `duration`, a playhead at the Clock's time (wrapped by `after`), seeking the Clock by clicking or dragging on the ruler, and one row per track showing its name, current value and keys as diamonds. The selected track shows its value curve, sampled from `valueAt`. Spec: `.scratch/keyframe-editor/spec.md`.

**Blocked by:** 01

**Status:** resolved

- [x] The playhead follows the Clock while playing and after a seek, and redraws only then
- [x] Clicking or dragging on the ruler seeks the Clock
- [x] Rows show each track's keys at their times and its current value
- [x] The selected track's curve shows its easing, fitted to its lowest and highest keys with 10% padding (a flat track spans its value ± 1)
- [x] Pointer events inside the Display never pan or select on the Board

## Comments

- The playhead shows the time the node is reading: the Clock's, or the wired `time` input when there is one. The ruler always seeks the Clock.
