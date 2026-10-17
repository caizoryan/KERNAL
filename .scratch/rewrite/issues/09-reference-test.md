# 09: Reference: `test`

**What to build:** The smallest reference document passes: port `circle` and `paragraph`, and confirm `canvas` and `pdfCanvas` work as Frames.

**Blocked by:** 06 (Marks and renderers); 08 (Migration and old-mark capture)

**Status:** done

- [x] `circle` and `paragraph` components exist under the new contract
- [x] The migrated `test` Document opens and renders in Frames
- [x] Its reference test passes (marks equal the captured old marks)

## Comments

- Implemented 2026-10-17. The paragraph layout preserves the old word placement using independently measured default-font metrics. Both Canvas and SVG Frames receive the captured marks.
- Validation: all seven reference documents (78 Frames) pass with no pending tests; the complete suite passes 71 tests.
