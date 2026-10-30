# 09: Copy and paste keep References

**What to build:** Copying nodes also copies the References into them whose source is outside the copy, and pasting keeps those pointing at the same source. References between copied nodes point at the pasted copies. Pasted into a Document where a source doesn't exist, the Reference is kept, broken, and comes alive if a node of that name appears. Drawn edges behave as today (only those between copied nodes are kept). Spec: `.scratch/references/spec.md` (decision 10, "Copy, paste, delete").

**Blocked by:** 08

**Status:** resolved

- [x] Copying a path whose `fill` references an uncopied colour node pastes a path still filled by it
- [x] Copying both pastes a path referencing the new colour copy
- [x] Pasting into another Document without the source keeps the Reference, broken
- [x] Duplicate behaves the same as copy and paste
- [x] Node `--test` tests cover copyNodes and pasteNodes with References

**Notes:** `copyNodes` now takes References into copied nodes whose source is outside the copy; `pasteNodes` remaps sources that were copied and keeps the rest by name (broken if absent). `duplicateNodes` already repeated edges into copies; it now skips References out of a duplicated node into one left behind. No `app/board.js` change needed. Not checked in a browser by hand; covered by `test/edits.test.js`.
