# 12: Reference: `invasive-quick-print`

**What to build:** Port the remaining components `invasive-quick-print` uses. Its `lineEditor` and `physariumCanvas` nodes stay as errored missing-component nodes; everything else matches.

**Blocked by:** 10 (Reference: `ghost-new`)

**Status:** done

- [x] Ported: `add`, `line`, `colorSliders`, `NamedObject`
- [x] `lineEditor` and `physariumCanvas` nodes show as errored and do not break the rest
- [x] The reference test passes for every mark not produced by the dropped nodes

## Comments

- Implemented 2026-10-17. The remaining utility, colour and drawing components are ported. lineEditor and physariumCanvas remain isolated missing-component errors. Unwired function argument defaults are recovered during migration.
- Validation: all seven reference documents (78 Frames) pass with no pending tests; the complete suite passes 71 tests.
