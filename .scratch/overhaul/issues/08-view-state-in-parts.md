# 08: View state is read in parts and changed by named steps

**What to build:** `current()` (`app/board.js:82`) builds a new object from `view()` on every call, and every part of View state is read through it, so a reader of the selection or the mode also re-runs on every pan step (perf audit finding 2: 9–10 ms and 3,400–3,800 computations per pan step on `wg-third-doorway`). Writers spread the whole view back with `update({ ...})` from many handlers. Do two things. First, in `core/view-state.js`, make every change to View state a named pure step from one View state to the next (pan, zoom about a point, select, mode, level, Focus, pin and unpin, Spotlight, panels, a node's own view settings), tested with plain values. Second, add a small Board model in `app/` that reads View state as separate memos with equality, one per part, and hands them to the Board, the Outline, the Inspector and the Frame editor. Spec: `.scratch/overhaul/spec.md` (Phase 2 design, modules 1 and 4).

**Blocked by:** 06

**Status:** ready-for-agent

- [ ] Pan, zoom, mode, level, Focus, panels, pinned, Spotlight, Spotlight lock and the three selection lists are each their own memo; a list keeps its identity when its items are equal
- [ ] A pan step does not re-run node views, the Inspector or the Outline (check with a computation count)
- [ ] No handler in `app/board.js`, `app/outline.js` or `components/frame/frame-display.js` builds a View state by spreading; each calls a named step
- [ ] Entering tune mode still opens the Inspector and closes the Palette; a Frame that stops being a Frame still leaves the Spotlight; a rename still moves the selection (ADR 0002)
- [ ] Node tests cover each step, including zoom about a point keeping that point still
- [ ] The Board model holds no decisions: no `if` beyond wiring (anything else moves to `core/`)
- [ ] Pan cost and computations per pan step on `wg-third-doorway` are recorded under Comments

## Comments
