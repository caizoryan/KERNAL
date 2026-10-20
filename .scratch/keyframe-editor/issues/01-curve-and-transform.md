# 01: Keyframe curve maths and the keyframes component

**What to build:** `components/keyframes/curve.js` (DOM-free): `valueAt(keys, t, { duration, after })` with the easings `linear`, `hold`, `ease-in`, `ease-out`, `ease-in-out`, and `after` = `hold` | `loop` | `pingpong`. The `keyframes` component declares `time`, takes an optional `time` input that replaces the Clock's, and outputs one number per track, named after it. No Display yet. Spec: `.scratch/keyframe-editor/spec.md`.

**Blocked by:** None (can start immediately)

**Status:** resolved

- [x] Before the first key the track holds the first value; after the last it follows `after`
- [x] Between two keys the value eases by the earlier key's `ease`; `hold` steps
- [x] Unsorted keys are read in time order; two keys at one time take the later
- [x] A wired `time` replaces the Clock's time
- [x] Each track is an output named after it; a track with no keys outputs nothing
- [x] Node `--test` tests cover every easing, each `after`, and a two-track node
