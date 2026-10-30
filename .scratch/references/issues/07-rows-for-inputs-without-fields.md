# 07: Rows for inputs without fields

**What to build:** The Inspector shows a row for every input of the selected nodes, including inputs with no field (`marks`, `handle`). Such a row shows its source chip, or an empty slot with an `@` button that opens the search. A collecting input shows one row per edge, in edge order and draggable (as the Inspector's connection rows are today), plus an empty row whose `@` adds another Reference at the end. Spec: `.scratch/references/spec.md` (decision 8, "Inspector").

**Blocked by:** 05

**Status:** ready-for-agent

- [ ] A Frame's `marks` input lists each incoming edge as a chip, in order
- [ ] The empty row's `@` adds a Reference at the end; dragging reorders
- [ ] A chip's × removes only that row's edge
- [ ] A `handle` input can be referenced the same way, and the Frame mounts that Handle
