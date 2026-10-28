# 04: Select, move and delete ties

**What to build:** Ties are a third kind of selection. Clicking a tie's bar selects it (⇧ adds), dragging moves the selection live with one Transaction on release, ⌫ deletes selected ties (their edges are untied and drawn plainly) together with any selected nodes and edges, ⇧ drag band select picks up ties in the region, Escape clears them. Selected ties take the selected colour; hovered ones the edge hover tint. Spec: `.scratch/ties/spec.md` (Gestures, Edits).

**Blocked by:** 02

**Status:** resolved

- [x] Selection in View state includes ties
- [x] Dragging a tie moves it and its edges follow; one undo moves it back
- [x] ⌫ on a tie removes it and strips it from every edge's list in one Transaction
- [x] ⌫ on a mixed selection deletes nodes, edges and ties in one Transaction
- [x] Band select includes ties whose position is inside the region
- [x] Node `--test` tests cover moving and removing ties

**Notes:** `moveTies` / `removeTies` in `core/edits.js`; `selection.ties` in `BLANK_VIEW`; `onTieDown`, `tieShown` and band select in `app/board.js`. Tested with Node tests in `test/edits.test.js`; the gestures were not tried by hand in the app.
