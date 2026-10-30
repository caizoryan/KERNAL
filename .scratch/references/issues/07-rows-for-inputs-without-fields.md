# 07: Rows for inputs without fields

**What to build:** The Inspector shows a row for every input of the selected nodes, including inputs with no field (`marks`, `handle`). Such a row shows its source chip, or an empty slot with an `@` button that opens the search. A collecting input shows one row per edge, in edge order and draggable (as the Inspector's connection rows are today), plus an empty row whose `@` adds another Reference at the end. Spec: `.scratch/references/spec.md` (decision 8, "Inspector").

**Blocked by:** 05

**Status:** resolved

- [x] A Frame's `marks` input lists each incoming edge as a chip, in order
- [x] The empty row's `@` adds a Reference at the end; dragging reorders
- [x] A chip's × removes only that row's edge
- [x] A `handle` input can be referenced the same way, and the Frame mounts that Handle

**Notes:** `connections()` in `core/inspector.js` now lists every input without a field (fed or not) and every collecting input with several edges, each edge with its chip `source` and `reference`. `Connections` in `app/inspector.js` renders a chip row per edge (click to rewire just that edge, × cuts just that edge, drag to reorder when it collects) plus an empty `@` row (collecting inputs always, others when unfed). `pickReference` now keeps a rewired row in its place in the edge order. Checked by hand in a browser on a Frame (add, rewire, ×). Drag reordering and picking a Handle through the UI were not exercised by hand (the handle path is covered by an evaluation test).
