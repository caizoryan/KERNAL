# 07: Re-profile after Phase 1

**What to build:** Run the harness from 01 on the same documents and compare with the baseline, to see what Phase 1 bought and what Phase 2 should start with. The perf audit inferred the cause of the lag from code reading and computation counts, so how much of the per-move cost remains (in the Edge layout memo in particular) is unknown until this is measured. Spec: `.scratch/overhaul/spec.md` (Phase 1 exit test).

**Blocked by:** 01, 02, 03, 04, 05, 06

**Status:** done (hand checks approved 2026-11-10)

- [x] Before and after, per document: per-mouse-move cost for node drag, Inspector scrub and pan, and Solid computations per drag move, saved as `.scratch/overhaul/after-phase-1.md`
- [x] Exit test judged: a node drag on `wg-third-doorway` costs about what it does on `wg-chain` (baseline 26–31 ms against 3.8 ms)
- [x] A CPU profile of one drag on `wg-third-doorway` names what is left, with the Edge layout's share stated
- [x] The release hitch (perf audit finding 9) is measured on release of a drag
- [x] `.scratch/overhaul/spec.md` is updated: what Phase 2 should take first, and whether the Edge layout moves forward

## Comments

Measurement work complete: [../after-phase-1.md](../after-phase-1.md), with raw results and a sampled drag profile retained under `../profiling/`. Clean headline pass, separate node-binding counter pass, separate CPU pass, and a refreshed baseline from detached `4df47fd` (worktree removed). Documents were copied; originals untouched.

Verdict: **Phase 1 performance exit test is not met**. Big-document drag is 10.3 ms / 2,482 computations versus small-document 5.5 ms / 191, although it is much better than either the historical or refreshed old-code baseline. Edge layout is 12.9% of non-idle sampled drag time, with additional Edge DOM cost. Server echo processing drops to 0.4 ms on the big Document; local release still costs 18.4 ms (one sample each).

Spec updated: 08 and 10 first, then bring 11 forward before selection cleanup. Human review/manual acceptance remains; instructions in [../manual-testing.md](../manual-testing.md). The Wilson tune-mode harness check lacked an on-screen Frame in both old and new runs and must not be counted as a pass.
