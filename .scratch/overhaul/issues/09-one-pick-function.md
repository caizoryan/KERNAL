# 09: One pick function for the selection

**What to build:** Each pointer handler has its own shift and toggle rules: the node title (`app/board.js:525`), the Board's background and region select (`app/board.js:306`–`350`), the Outline's rows (`app/outline.js:31`–`35`) and marks in a Frame (`components/frame/frame-display.js:107`). The perf audit's selection findings 3, 4 and 7 are the places they disagree. Build one pure function, among the View state steps of 08, that takes the selection, what was picked (nodes, Edges, Ties, or nothing) and the modifier keys, and returns the next selection. Every handler calls it. Spec: `.scratch/overhaul/spec.md` (Phase 2 design, module 1). Findings: `.scratch/perf-audit/report.md` (Selection findings).

**Blocked by:** 08

**Status:** ready-for-agent

Decided by the maintainer, 2026-11-09:

1. **Click, without dragging, on a node already in a multi-selection** (finding 3). Narrow the selection to that node on release; a drag still moves them all. Today it does nothing.
2. **⇧ on empty Board** (finding 4). A ⇧-click on empty space keeps the selection; a ⇧ region select adds what it catches. Today the click clears and the region replaces.
3. **⌘-click on an Outline row** (finding 7). Same as ⇧: toggle the row. Today it is a plain click. On the Board ⌘-click on a title toggles pass-through, which stays.
4. **A pick in the Outline or in a Frame, with ⇧** (finding 7). Keeps the selected Edges and Ties, as a ⇧-click on a node title does. A plain pick replaces everything.

- [ ] One function; the four handlers hold no shift or toggle logic of their own
- [ ] The decided behaviours above, each with a Node test
- [ ] Everything not listed behaves as today: a plain click selects one, ⇧ toggles, a click on empty Board clears, a click on a group's name in the Outline selects its nodes
- [ ] Checked by hand on the Board, in the Outline (tune mode) and in a Frame with Handles wired in
- [ ] `GLOSSARY.md` (Frame, Outline) is updated where a decided behaviour differs from what it says

## Comments
