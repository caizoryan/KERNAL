# 13: The Board's remaining decisions, tested

**What to build:** After 08–12 the Board still holds a few decisions that need no DOM and have no test. Move each into `core/` (Board layout or the View state steps) and test it with plain values: what a region select catches (nodes by overlap, Edges by any point of their route, Ties by position; `app/board.js:323`–`347`); where a paste lands (the shift by how far the middle of the view moved since the copy, and the cascade of 30 points for repeated pastes; `app/board.js:780`–`815`); a nudge run (accumulate an offset, preview, commit once the keys go quiet or the selection or mode changes; `app/board.js:704`–`739`); and the size of the Spotlight's picture (`spotlightScale`, `app/board.js:1229`, exported but untested). When this is done `Board()` maps pointer and keyboard events to those calls and renders. Spec: `.scratch/overhaul/spec.md` (Phase 2 design, modules 1 and 3).

**Blocked by:** 05 (the nudge run commits through the edit gesture), 08, 11

**Status:** ready-for-agent

- [ ] Region select: a Node test per kind caught, including that pinned and hidden nodes are never caught
- [ ] Paste placement: tests for an unmoved view, a moved view, and three pastes in a row
- [ ] Nudge run: driven in a test with a fake timer and fake `preview` and `transact`: several presses make one Transaction; a selection or mode change commits early; ⇧ steps by ten
- [ ] `spotlightScale` has tests for a Frame smaller and larger than the window
- [ ] The two unrelated `drag` helpers (`app/board.js:1430` and `core/handles.js:220`) have distinct names
- [ ] `Board()` holds no geometry or selection arithmetic of its own; what remains is listed under Comments, with a line count before and after
- [ ] Checked by hand: region select with ⇧, copy and paste after panning, a nudge run, the Spotlight

## Comments
