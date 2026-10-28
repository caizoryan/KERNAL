# 05: Ties never outlive their edges

**What to build:** Every edit that removes or rebuilds edges also removes the ties it leaves with no edges, in the same Transaction, by one shared rule. Deleting edges or nodes, replacing nodes (kept edges keep their ties, since they are cloned), splicing a node onto edges (the new edges start untied) and the other edits that rebuild connections all follow it. A tie with one edge left stays. Spec: `.scratch/ties/spec.md` (Edits: Changed).

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] Deleting the last edge through a tie removes the tie; one undo restores both
- [ ] Deleting a node removes ties held only by its edges
- [ ] Replacing a node keeps the ties of the edges it keeps
- [ ] Splicing a node onto tied edges leaves the new edges untied and removes emptied ties
- [ ] Every edge-rebuilding edit is checked, with a Node `--test` test each
