# 10: Reference: `ghost-new`

**What to build:** Variables become an Evaluation concept (named writer, readers anywhere, treated as edges), and the components `ghost-new` uses are ported, including the first custom control: `slider2D`.

**Blocked by:** 09 (Reference: `test`)

**Status:** done

- [x] Variables: `create-variable`/`read-variable` are thin components; evaluation treats readers as connected to the writer (ordering, dirtiness and cycles included)
- [x] Ported: `string`, `number`, `slider`, `slider2D`, `Object`, `mul`, `text`, `image`, `horizontal-line`, `type-grid`, `ghost`, `LOG`, `canvasCollector` (as Frame)
- [x] `slider2D` provides a custom point control that receives node data and emits edits only, reusable for any point field
- [x] Seam-1 tests cover variables
- [x] The `ghost-new` reference test passes

## Comments

- Implemented 2026-10-17. Variables participate in evaluation ordering, incremental invalidation and cycle detection. The reusable point control edits canonical point data; wired axes override it. The graphic, value and grid ports reproduce every ghost-new Frame.
- Validation: all seven reference documents (78 Frames) pass with no pending tests; the complete suite passes 71 tests.
