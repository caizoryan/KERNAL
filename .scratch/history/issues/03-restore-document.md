# 03: Restore the whole Document

**What to build:** From a Log position, Restore turns the current Document into the past one, component versions included, as one Transaction named `restore to <when>`. Operations come from comparing the two plain Documents (or `Automerge.diff`). Spec: `.scratch/history/spec.md`.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] After Restore the Document equals the past Document
- [ ] It is one Transaction and Undo puts the Document back
- [ ] Component versions in use then come back
- [ ] It merges like any Transaction with a collaborator's concurrent edit
