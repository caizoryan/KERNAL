# 08: View state is read in parts and changed by named steps

**What to build:** `current()` (`app/board.js:82`) builds a new object from `view()` on every call, and every part of View state is read through it, so a reader of the selection or the mode also re-runs on every pan step (perf audit finding 2: 9–10 ms and 3,400–3,800 computations per pan step on `wg-third-doorway`). Writers spread the whole view back with `update({ ...})` from many handlers. Do two things. First, in `core/view-state.js`, make every change to View state a named pure step from one View state to the next (pan, zoom about a point, select, mode, level, Focus, pin and unpin, Spotlight, panels, a node's own view settings), tested with plain values. Second, add a small Board model in `app/` that reads View state as separate memos with equality, one per part, and hands them to the Board, the Outline, the Inspector and the Frame editor. Spec: `.scratch/overhaul/spec.md` (Phase 2 design, modules 1 and 4).

**Blocked by:** 06

**Status:** done (hand checks approved 2026-11-10)

- [x] Pan, zoom, mode, level, Focus, panels, pinned, Spotlight, Spotlight lock and the three selection lists are each their own memo; a list keeps its identity when its items are equal
- [x] A pan step does not re-run node views, the Inspector or the Outline (check with a computation count)
- [x] No handler in `app/board.js`, `app/outline.js` or `components/frame/frame-display.js` builds a View state by spreading; each calls a named step
- [x] Entering tune mode still opens the Inspector and closes the Palette; a Frame that stops being a Frame still leaves the Spotlight; a rename still moves the selection (ADR 0002)
- [x] Node tests cover each step, including zoom about a point keeping that point still
- [x] The Board model holds no decisions: no `if` beyond wiring (anything else moves to `core/`)
- [x] Pan cost and computations per pan step on `wg-third-doorway` are recorded under Comments

## Comments

2026-11-09 implementation in progress: Board reads selection, panels, pins, node settings, mode, level, Focus and Spotlight through per-part memos, and pinned geometry through pan/zoom memos. Named pure transitions and the separate Board model are not yet implemented; pan computation counts and manual acceptance have not been measured. All acceptance boxes remain open.

Phase 2 completion follow-up: all View writers in Board use the named pure transitions in `core/view-state.js`; the Outline and Frame forward picks to the same transition boundary instead of building View state. `app/board-model.js` now owns equality-checked pan, zoom, mode, level, Focus, panels, pins, Spotlight, lock, node/Outline settings and all three selection lists, plus the shared index. It contains reactive wiring, not gesture decisions. `test/view-transitions.test.js` covers transitions, tune panels, modifiers and stationary-point zoom; `test/board-model.test.js` drives 50 pans through vendored Solid and observes zero notifications to every non-pan part. The browser acceptance script also checks rename/Spotlight atomicity and permanently leaving Spotlight when a Frame changes Component.

Disposable-copy profiling against a fresh archive of `02ccdbd`: big-Document pan **13.1 → 6.7 ms median**, **3,789 → 21 computations/move** (p95 16.6 → 7.9 ms). A separate `NODE_VIEWS=1` pass reports no node class/style updates during either pan gesture. Raw measurements and limitations: [../after-phase-2.md](../after-phase-2.md). Manual visual acceptance is still open.

Current automated acceptance: `npm test` **608 passed, 0 failed, 0 skipped**; `npm run test:board` passed the actual Chrome/two-tab handler checks with no page errors. `git diff --check` passed. Independent review and the explicitly unchecked human acceptance items remain open. Current measurements and limitations are consolidated in [../after-phase-2.md](../after-phase-2.md).
