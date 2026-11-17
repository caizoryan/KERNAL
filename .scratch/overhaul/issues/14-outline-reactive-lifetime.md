# 14: Keep Outline lists reactive across topology changes

Status: done (hand checks approved 2026-11-10)

**Priority:** first Phase 5 delivery. **Blocked by:** none.

## Problem

`app/outline.js` constructs both group and row lists inside zero-arity Show children (`h(Show, ..., () => h(For, ...))`). The retained audit confirmed that vendored hyperscript's one-shot thunks can leave cached DOM whose reactive owner has been disposed when list output changes. Heading and selection state advance while old rows/highlights remain. See `../../perf-audit/appendix/selection-findings.md`, finding 1. Both vulnerable constructions remain in current source.

## Build

Establish stable ownership for both lists, using a pattern verified against `vendor/solid/h.js` and Show semantics. Preserve keyed row identity and embedded Displays during ordinary updates; clean up removed rows and do not leak roots. The audit's fix preconstructed the list values outside the tracked Show callback; verify the selected approach also survives condition toggles and disposal. Do not solve this by remounting the entire Outline on every selection/edit.

Extend `scripts/check-board-model.mjs` or a dedicated browser regression. Compare rendered row IDs with `core/outline.js`, not just the heading. Audit analogous Show/For constructions in Board/Inspector; only change proven affected patterns, recording other findings separately.

## Acceptance

- [x] Regression fails before the fix for Frame changes with different group membership and component→steps→component regrouping.
- [x] Repeated Frame/regroup/sort/fold cycles, row additions/removals, rename/delete/undo and empty→nonempty transitions keep rendered IDs equal to model IDs.
- [x] After each cycle, current row clicks update Board selection, Outline highlight and Inspector consistently; Shift/Command semantics remain correct.
- [x] Embedded Display edits stay live; unaffected rows/Displays do not remount on selection-only changes; removal/unmount cleans up.
- [x] Both list levels fixed; similar constructions inspected and results documented.
- [x] Full Node suite and browser checks pass; manual repeated-Frame and regroup checks recorded separately.

## Comments

Planning only. This is a rendering-lifetime defect left outside Phase 2, not evidence that its new selection transition is itself the cause. Coordinate with ticket 15 but keep regressions attributable.

2026-11-09: Built. `app/outline.js` now builds both lists once under a stable owner: the group `For` is constructed outside the outer Show callback, and each group's row `ul`/`For` outside its fold Show (the Shows only mount the prebuilt value). Root cause was slightly broader than the ticket: `For` callbacks returned uncalled one-shot hyperscript thunks (section, li), so row/group effects (classList, labels) were owned by the insert effect that first resolved them and were disposed on its re-run; those callbacks now call their thunks (`h(...)()`) so each row owns its effects. Keyed rows and embedded Displays are untouched on selection-only changes (asserted by DOM identity).
Tests: new `scripts/check-outline.mjs` (disposable document, real Chrome; wired into `npm run test:board` after the Board check). It compares rendered group/row IDs with `core/outline.js` after Frame changes, regroup/sort/fold cycles, empty->nonempty, row add/rename/delete/undo, clicks every current row (Board selection + Outline highlight), Shift/Command, and row-identity. It failed on the old code at the first Frame change (stale rows from the previous Frame) and the fold cycle (group `folded` class not updating) and passes now.
Audit of other Show/For constructions (not changed, no failure proven): `app/inspector.js` kinds/name `For` callbacks (lines ~71, ~78) return uncalled thunks; `app/board.js` port lists (~1166-1190) and `For` callbacks for clusters/edges/ties/nodes (~798-846) likewise; the Inspector sections/fields already use the called-thunk pattern. Worth a separate repro if stale Inspector kinds or port markers are ever seen.
Remains for a human: manual repeated-Frame and regroup check with Board/Outline/Inspector agreement on a real Document; Display interactivity (slider drag) inside Outline rows after several cycles. Inner fold Show now keeps a folded group's rows alive (hidden, not rebuilt) which also preserves Displays across fold/unfold.
