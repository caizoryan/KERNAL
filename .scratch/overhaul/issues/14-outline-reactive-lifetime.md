# 14: Keep Outline lists reactive across topology changes

Status: ready-for-agent

**Priority:** first Phase 5 delivery. **Blocked by:** none.

## Problem

`app/outline.js` constructs both group and row lists inside zero-arity Show children (`h(Show, ..., () => h(For, ...))`). The retained audit confirmed that vendored hyperscript's one-shot thunks can leave cached DOM whose reactive owner has been disposed when list output changes. Heading and selection state advance while old rows/highlights remain. See `../../perf-audit/appendix/selection-findings.md`, finding 1. Both vulnerable constructions remain in current source.

## Build

Establish stable ownership for both lists, using a pattern verified against `vendor/solid/h.js` and Show semantics. Preserve keyed row identity and embedded Displays during ordinary updates; clean up removed rows and do not leak roots. The audit's fix preconstructed the list values outside the tracked Show callback; verify the selected approach also survives condition toggles and disposal. Do not solve this by remounting the entire Outline on every selection/edit.

Extend `scripts/check-board-model.mjs` or a dedicated browser regression. Compare rendered row IDs with `core/outline.js`, not just the heading. Audit analogous Show/For constructions in Board/Inspector; only change proven affected patterns, recording other findings separately.

## Acceptance

- [ ] Regression fails before the fix for Frame changes with different group membership and component→steps→component regrouping.
- [ ] Repeated Frame/regroup/sort/fold cycles, row additions/removals, rename/delete/undo and empty→nonempty transitions keep rendered IDs equal to model IDs.
- [ ] After each cycle, current row clicks update Board selection, Outline highlight and Inspector consistently; Shift/Command semantics remain correct.
- [ ] Embedded Display edits stay live; unaffected rows/Displays do not remount on selection-only changes; removal/unmount cleans up.
- [ ] Both list levels fixed; similar constructions inspected and results documented.
- [ ] Full Node suite and browser checks pass; manual repeated-Frame and regroup checks recorded separately.

## Comments

Planning only. This is a rendering-lifetime defect left outside Phase 2, not evidence that its new selection transition is itself the cause. Coordinate with ticket 15 but keep regressions attributable.
