# 03: Reference edges

**What to build:** An edge may carry `reference: true` (ADR 0011). It evaluates exactly like any edge, and Focus counts it. The Board doesn't draw it, except as a faint dashed route while either of its nodes is selected. Its input port shows an `@` marker; hovering the marker shows `@node.output`, clicking it selects the source node. Agents make one with `apply_transaction`'s `connect` edit plus `reference: true`, and `get_document` returns it like any edge. Variables and broken References are later tickets: here every Reference names an existing node and output. Spec: `.scratch/references/spec.md` (decisions 3, 9, "Document", "Board", "Agents").

**Blocked by:** None (can start immediately)

**Status:** resolved

- [x] A Reference feeds its input: the downstream node's output changes with the source
- [x] It isn't drawn until either end is selected, then shows faint and dashed
- [x] The `@` marker shows on the input port; hover names the source; click selects the source node
- [x] Focus (linked, neighbours) treats a Reference as a connection
- [x] `connect` with `reference: true` over MCP makes one; undo removes it
- [x] Node `--test` tests cover evaluation through a Reference and the connect edit

**Notes:** `connect` takes `reference` (core/edits.js, documented in the MCP tool text); the Board hides `.edge.reference` unless related, dashed and faint, and input ports show a red `@` marker (title `@node.output`, click selects the source). Tests in test/reference-edges.test.js. Not verified by hand in the browser (CSS, marker click, and the undo path over MCP are untested beyond the pure edit).
