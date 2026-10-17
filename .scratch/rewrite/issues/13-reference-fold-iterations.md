# 13: Reference: `fold-iteration-1` and `fold-iteration-2`

**What to build:** Port the fold family, including `fold`'s custom line-editor control, so the largest reference documents pass. The fold's zoom is view state, not node data.

**Blocked by:** 11 (Reference: `ghost-quads` and `ghost-booklet-tests`)

**Status:** done

- [x] Ported: `fold` (with a custom fold-line control), `fold-typer`, `ObjectMerge`, `ValueObjectGet`, `floor`, `null`, `vertical-line`
- [x] The fold's zoom is kept as view state per viewer
- [x] Both fold reference tests pass

## Comments

- Implemented 2026-10-17. The fold geometry and typer produce the captured quadrilateral and bounds marks. Fold lines have a reusable custom editor; zoom is stored in per-viewer node view settings. Unwired call defaults are restored, and numerical comparisons allow 1e-9 point trigonometric rounding.
- Validation: all seven reference documents (78 Frames) pass with no pending tests; the complete suite passes 71 tests.
