# 10: Reference: `ghost-new`

**What to build:** Variables become an Evaluation concept (named writer, readers anywhere, treated as edges), and the components `ghost-new` uses are ported, including the first custom control: `slider2D`.

**Blocked by:** 09 (Reference: `test`)

**Status:** ready-for-agent

- [ ] Variables: `create-variable`/`read-variable` are thin components; evaluation treats readers as connected to the writer (ordering, dirtiness and cycles included)
- [ ] Ported: `string`, `number`, `slider`, `slider2D`, `Object`, `mul`, `text`, `image`, `horizontal-line`, `type-grid`, `ghost`, `LOG`, `canvasCollector` (as Frame)
- [ ] `slider2D` provides a custom point control that receives node data and emits edits only, reusable for any point field
- [ ] Seam-1 tests cover variables
- [ ] The `ghost-new` reference test passes
