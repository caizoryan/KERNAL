# 06: Ties move with nodes

**What to build:** Moving nodes (dragging a title, or a Cluster by its label) also moves every tie whose edges all have both ends in the moved set, by the same amount, in the same Transaction. Ties that also serve nodes left behind stay put. Selected ties move with the selection regardless. Spec: `.scratch/ties/spec.md` (Edits: `moveNodes`).

**Blocked by:** 04

**Status:** ready-for-agent

- [ ] Moving a self-contained subgraph carries its ties along and keeps its bundles intact
- [ ] Moving one of several reviewers fed by a bundle leaves the shared tie in place
- [ ] Dragging a Cluster moves the ties inside it
- [ ] One undo reverts nodes and ties together
- [ ] Node `--test` tests cover both cases
