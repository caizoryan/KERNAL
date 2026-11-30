# 07: Merge into original, Update from original

**What to build:** On a Branch, **Merge into original** and **Update from original**. The server builds the merged Document without saving it and returns `{ before, after, conflicts }`, where `conflicts` lists fields both sides changed since the branch point (including same-id nodes added on both sides and component versions that differ). The person sees the changes and accepts before it lands. Edit access on the Document being changed is enough. Spec: `.scratch/history/spec.md`.

**Blocked by:** 05

**Status:** ready-for-agent

- [ ] Nothing changes until the person accepts
- [ ] Conflicts are listed, including a node moved on both sides
- [ ] Update from original works the same way in reverse
- [ ] Merging needs edit access on the target only
