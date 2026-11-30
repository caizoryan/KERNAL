# 02: Read-only History slider

**What to build:** The History panel's slider moves through Log positions, kept in per-Viewer View state. Moving it (debounced) asks the server for the Document at that position and shows it on the Board read-only. Any edit offers **Restore** or **Branch from here** instead; ⌘Z does nothing while looking back. Dragging to the end returns to the live Document. The track is marked by author colour and by gaps in time, and positions inside merged offline work are marked. Spec: `.scratch/history/spec.md`.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] Scrubbing on one tab never moves another Viewer's Board
- [ ] Edits, gestures and ⌘Z are refused while looking back
- [ ] The end of the slider is the live Document, which keeps updating
- [ ] Track shows authors and time gaps
