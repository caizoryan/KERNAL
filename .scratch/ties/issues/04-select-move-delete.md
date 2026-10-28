# 04: Select, move and delete ties

**What to build:** Ties are a third kind of selection. Clicking a tie's bar selects it (⇧ adds), dragging moves the selection live with one Transaction on release, ⌫ deletes selected ties (their edges are untied and drawn plainly) together with any selected nodes and edges, ⇧ drag band select picks up ties in the region, Escape clears them. Selected ties take the selected colour; hovered ones the edge hover tint. Spec: `.scratch/ties/spec.md` (Gestures, Edits).

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] Selection in View state includes ties
- [ ] Dragging a tie moves it and its edges follow; one undo moves it back
- [ ] ⌫ on a tie removes it and strips it from every edge's list in one Transaction
- [ ] ⌫ on a mixed selection deletes nodes, edges and ties in one Transaction
- [ ] Band select includes ties whose position is inside the region
- [ ] Node `--test` tests cover moving and removing ties
