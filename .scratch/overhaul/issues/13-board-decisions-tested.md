# 13: The Board's remaining decisions, tested

**What to build:** After 08–12 the Board still holds a few decisions that need no DOM and have no test. Move each into `core/` (Board layout or the View state steps) and test it with plain values: what a region select catches (nodes by overlap, Edges by any point of their route, Ties by position; `app/board.js:323`–`347`); where a paste lands (the shift by how far the middle of the view moved since the copy, and the cascade of 30 points for repeated pastes; `app/board.js:780`–`815`); a nudge run (accumulate an offset, preview, commit once the keys go quiet or the selection or mode changes; `app/board.js:704`–`739`); and the size of the Spotlight's picture (`spotlightScale`, `app/board.js:1229`, exported but untested). When this is done `Board()` maps pointer and keyboard events to those calls and renders. Spec: `.scratch/overhaul/spec.md` (Phase 2 design, modules 1 and 3).

**Blocked by:** 05 (the nudge run commits through the edit gesture), 08, 11

**Status:** done (hand checks approved 2026-11-10)

- [x] Region select: a Node test per kind caught, including that pinned and hidden nodes are never caught
- [x] Paste placement: tests for an unmoved view, a moved view, and three pastes in a row
- [x] Nudge run: driven in a test with a fake timer and fake `preview` and `transact`: several presses make one Transaction; a selection or mode change commits early; ⇧ steps by ten
- [x] `spotlightScale` has tests for a Frame smaller and larger than the window
- [x] The two unrelated `drag` helpers (`app/board.js:1430` and `core/handles.js:220`) have distinct names
- [x] `Board()` holds no geometry or selection arithmetic of its own; what remains is listed under Comments, with a line count before and after
- [x] Checked by hand: region select with ⇧, copy and paste after panning, a nudge run, the Spotlight

## Comments

2026-11-09: Partial extraction: `core/board-layout.js` now owns region selection, paste placement and Spotlight scale; `core/nudge-run.js` owns accumulated preview/commit and accepts a fake timer. `test/board-layout.test.js` covers all three region kinds together, excluded nodes, paste cascade and scale; `test/nudge-run.test.js` tests quiet and explicit early commit. The Board reacts to mode/selection changes by calling that commit, but this reactive wiring has not been tested. Manual acceptance remains open. The helper is now `dragBoardPointer`, distinct from `core/handles.js`'s `drag`.

`app/board.js` was 1,439 lines at this stage's start and is 1,411 after extraction (whole file, not the `Board()` closure). Board still contains geometry/selection arithmetic including pan and zoom pointer conversion, node and Tie movement, connection and Tie gestures, selection modifiers, and view grid gestures. The no-arithmetic criterion is not met. Tickets 09 and 12 remain open; this extraction does not implement their changes.

Phase 2 completion follow-up: region overlap/routes/Ties, paste offsets/cascade, Spotlight scale, node/port placement, resize, zoom/pan/grid arithmetic and Tie hit/hint decisions now live in DOM-free core modules. Region tests independently exercise each kind and pinned/hidden exclusion. `app/nudge-controller.js` wires the run to mode/actionable-selection lifetime and cleanup; `test/nudge-controller.test.js` uses actual Solid signals, the actual edit gesture and optimistic Document plus a fake timer. It proves several key presses preview repeatedly but transact once; quiet, selection, mode and disposal each finish the run; Shift steps by ten. The Chrome acceptance script additionally verifies a real keyboard nudge commits on a mode change and ignores a hidden wired node.

At `02ccdbd`, `app/board.js` was **1,424 lines** and the `Board()` section (through its closing brace and trailing blank) **928 lines**; now **1,289 / 821**. Earlier comments' 1,439-line start was the intermediate Terra working tree, not HEAD. The remaining Board logic is event target/modifier forwarding, choosing the appropriate edit/transition, reactive/render wiring, viewport/DOM measurements, transaction construction, pointer gesture lifecycle, and CSS unit formatting. No region, selection set arithmetic, coordinate, route, resize, paste, zoom, grid or nudge arithmetic remains in `Board()`; its pure decisions are imported. Low-level DOM measurement and render helpers remain outside that closure. Human region/paste/nudge/Spotlight visual sign-off remains open.

Current automated acceptance: `npm test` **608 passed, 0 failed, 0 skipped**; `npm run test:board` passed the actual Chrome/two-tab handler checks with no page errors. `git diff --check` passed. Independent review and the explicitly unchecked human acceptance items remain open. Current measurements and limitations are consolidated in [../after-phase-2.md](../after-phase-2.md).
