# 02: Tie edges with an ⌥ line

**What to build:** ⌥ dragging on the Board background draws a tie line; on release, the edges it crossed are tied at the mean of the crossing points, in one Transaction. The hint near the pointer says "add a control point" (one edge), "tie N edges" (several), or nothing. Ties are stored in the Document as positions, and each edge keeps its ordered list of ties (ADR 0010). A tie's angle comes from where its edges arrive from and leave to; its slots are ordered by where each edge arrives from, `--tie-pitch` (6) apart; edges reach a tie along its shared direction, as chained cubics. Each tie is drawn as a bar across its edges, hidden when all its edges are hidden. One tie per edge is enough here; chains are ticket 03. Spec: `.scratch/ties/spec.md`.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] ⌥ drag across three edges makes one tie they pass through side by side, parallel at the bar
- [ ] ⌥ drag across one edge makes a one-edge tie (a bend point)
- [ ] A line crossing nothing makes nothing
- [ ] Moving a source node re-sorts slots so edges enter the tie without crossing
- [ ] The bar sits across the bundle and follows as nodes move
- [ ] Undo removes the tie and restores the plain edges in one step
- [ ] The ⌥ drag is listed in the Board's gesture table
- [ ] Node `--test` tests cover direction, slot order, degenerate direction and the tie edit
