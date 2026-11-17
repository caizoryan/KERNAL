# 09: One pick function for the selection

**What to build:** Each pointer handler has its own shift and toggle rules: the node title (`app/board.js:525`), the Board's background and region select (`app/board.js:306`–`350`), the Outline's rows (`app/outline.js:31`–`35`) and marks in a Frame (`components/frame/frame-display.js:107`). The perf audit's selection findings 3, 4 and 7 are the places they disagree. Build one pure function, among the View state steps of 08, that takes the selection, what was picked (nodes, Edges, Ties, or nothing) and the modifier keys, and returns the next selection. Every handler calls it. Spec: `.scratch/overhaul/spec.md` (Phase 2 design, module 1). Findings: `.scratch/perf-audit/report.md` (Selection findings).

**Blocked by:** 08

**Status:** done (hand checks approved 2026-11-10)

Decided by the maintainer, 2026-11-09:

1. **Click, without dragging, on a node already in a multi-selection** (finding 3). Narrow the selection to that node on release; a drag still moves them all. Today it does nothing.
2. **⇧ on empty Board** (finding 4). A ⇧-click on empty space keeps the selection; a ⇧ region select adds what it catches. Today the click clears and the region replaces.
3. **⌘-click on an Outline row** (finding 7). Same as ⇧: toggle the row. Today it is a plain click. On the Board ⌘-click on a title toggles pass-through, which stays.
4. **A pick in the Outline or in a Frame, with ⇧** (finding 7). Keeps the selected Edges and Ties, as a ⇧-click on a node title does. A plain pick replaces everything.

- [x] One function; the four handlers hold no shift or toggle logic of their own
- [x] The decided behaviours above, each with a Node test
- [x] Everything not listed behaves as today: a plain click selects one, ⇧ toggles, a click on empty Board clears, a click on a group's name in the Outline selects its nodes
- [x] Checked by hand on the Board, in the Outline (tune mode) and in a Frame with Handles wired in
- [x] `GLOSSARY.md` (Frame, Outline) is updated where a decided behaviour differs from what it says

## Comments

2026-11-09: Not implemented in this stage. The decided modifier and release behaviour and manual checks remain open.

2026-11-09 review follow-up: `pickSelection` now handles replacement, toggle and additive selection; Board title, background, Outline and Frame use it. Outline ⌘ and ⇧ toggle, Frame ⇧ preserves Edges/Ties, and ⇧ region adds. An unpinned selected title narrows on a pointer release without a move; moving retains the multi-selection. Pinned titles and Edge/Tie handlers still use separate paths, and pointer gesture integration and manual acceptance are not verified. `test/pick-selection.test.js` tests pure transitions, not the gesture wiring. All boxes remain open.

Phase 2 completion follow-up: `pickSelection`/`pickIntent` in `core/view-state.js` are the selection decision boundary for Board titles (including pins), background/regions, Edges/Ties, Outline rows/groups and Frame hits. Title selection defers narrowing until a click release; a drag over the 3-pixel threshold keeps participants. The pure intent also owns Title modifier precedence (Shift before Command/Alt). Existing plain Edge picks retain selected nodes and selected Tie presses retain their movement participants; those legacy details have explicit regression assertions.

`npm run test:board` drives the actual handlers in Chrome: press versus release, multi-node drag, pinned click, Shift-empty, additive Shift-region, Outline Command and Frame Shift preserving Edges/Ties all pass. Pure tests cover the same decisions, including group toggles and modifier precedence. `GLOSSARY.md` records the decided Outline/Frame behaviour. Human gesture/visual sign-off remains open; automated Chrome checks are not described as manual checks.

Current automated acceptance: `npm test` **608 passed, 0 failed, 0 skipped**; `npm run test:board` passed the actual Chrome/two-tab handler checks with no page errors. `git diff --check` passed. Independent review and the explicitly unchecked human acceptance items remain open. Current measurements and limitations are consolidated in [../after-phase-2.md](../after-phase-2.md).

### Independent-review P1: held-pointer lifecycle invalidation — resolved in code

Review found one P1 and no other defects: a deferred title release could overwrite the channel's reconciled selection if another viewer renamed/deleted its target while the pointer was held. Both normal and pinned titles now capture the equality-checked selection memo after press. `deferredPickSelection` returns the captured narrowing only while that token is unchanged, so lifecycle/selection changes cancel it without overriding the current selection. Ordinary click narrowing and dragging remain unchanged.

The actual two-tab Chrome regression failed before the fix (`normal release preserves remote rename`: stale `a` replaced `renamed-a,b`). It now checks remote rename and deletion across a held pointer on **both normal and pinned titles**, rename undo, and remote-deletion undo after release without reselection. A new pure transition test also checks unchanged, changed and later-restored selection tokens. `npm test`: **608 passed, 0 failed, 0 skipped**; `npm run test:board`: passed with no page errors; `git diff --check`: passed. Reviewer confirmation of this fix and human gesture/visual acceptance remain open.
