# 07: Re-profile after Phase 1

**What to build:** Run the harness from 01 on the same documents and compare with the baseline, to see what Phase 1 bought and what Phase 2 should start with. The perf audit inferred the cause of the lag from code reading and computation counts, so how much of the per-move cost remains (in the Edge layout memo in particular) is unknown until this is measured. Spec: `.scratch/overhaul/spec.md` (Phase 1 exit test).

**Blocked by:** 01, 02, 03, 04, 05, 06

**Status:** ready-for-human

- [ ] Before and after, per document: per-mouse-move cost for node drag, Inspector scrub and pan, and Solid computations per drag move, saved as `.scratch/overhaul/after-phase-1.md`
- [ ] Exit test judged: a node drag on `wg-third-doorway` costs about what it does on `wg-chain` (baseline 26–31 ms against 3.8 ms)
- [ ] A CPU profile of one drag on `wg-third-doorway` names what is left, with the Edge layout's share stated
- [ ] The release hitch (perf audit finding 9) is measured on release of a drag
- [ ] `.scratch/overhaul/spec.md` is updated: what Phase 2 should take first, and whether the Edge layout moves forward

## Comments
