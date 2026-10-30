# 09: Copy and paste keep References

**What to build:** Copying nodes also copies the References into them whose source is outside the copy, and pasting keeps those pointing at the same source. References between copied nodes point at the pasted copies. Pasted into a Document where a source doesn't exist, the Reference is kept, broken, and comes alive if a node of that name appears. Drawn edges behave as today (only those between copied nodes are kept). Spec: `.scratch/references/spec.md` (decision 10, "Copy, paste, delete").

**Blocked by:** 08

**Status:** ready-for-agent

- [ ] Copying a path whose `fill` references an uncopied colour node pastes a path still filled by it
- [ ] Copying both pastes a path referencing the new colour copy
- [ ] Pasting into another Document without the source keeps the Reference, broken
- [ ] Duplicate behaves the same as copy and paste
- [ ] Node `--test` tests cover copyNodes and pasteNodes with References
