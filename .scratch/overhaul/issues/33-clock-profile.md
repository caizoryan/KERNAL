# 33: Profiling workloads for Clock playback and Component work

Status: ready-for-agent

**Phase:** 4, also used by Phase 3. **Effort:** S.

## What to build

The harness (`scripts/profiling/`) measures title drag, Inspector scrub and pan only. The perf audit never profiled Clock playback, and Phases 3–4 need these workloads to claim anything. Add the following, each optional by flag and reported in the same table format:

1. **Clock playback:** play the Clock for N frames on `woodgreen-3d-contd` (`keyframes`→`accordion`). Report per-frame main-thread cost, evaluator tick ms, transforms called per tick (add an instrumentation counter in the served copy of `evaluate.js`) and Solid computations.
2. **Effect parameter scrub:** a scrub on one GL effect field on `wilson-prism-glass-blend`.
3. **Path scrub into `intersections`:** on `wg-intersect-layouts`.
4. **Ribbon orbit drag:** on a Document with a ribbon Display.

Use disposable copies; the repo files are never modified (served through `page.route` as now).

## Acceptance

- [ ] `npm run profile -- --workloads clock,effect,intersect,orbit <docs>` runs each and prints the table. The README documents them.
- [ ] A baseline run on the current tree is saved to `.scratch/overhaul/profiling/phase-3-4-baseline.json`.

## Comments
