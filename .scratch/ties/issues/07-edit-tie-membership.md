# 07: Change a tie's edges

**What to build:** An ⌥ line that ends on an existing tie's bar adds the edges it crossed to that tie instead of making a new one (hint "add N edges to tie"; edges already in it are skipped). ⌥ clicking an edge where it passes through a tie unties it from that tie (hint "untie"); untying the last edge removes the tie. Each is one Transaction. Spec: `.scratch/ties/spec.md` (Gestures).

**Blocked by:** 02, 05

**Status:** ready-for-agent

- [ ] Adding edges to a tie keeps its position and re-slots the bundle
- [ ] Untying one edge returns it to its route without that tie; the rest stay tied
- [ ] Untying a one-edge tie removes it
- [ ] Both gestures are listed in the Board's gesture table
- [ ] Node `--test` tests cover adding to and untying from a tie
