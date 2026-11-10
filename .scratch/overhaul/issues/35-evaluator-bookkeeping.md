# 35: Evaluator bookkeeping per Document identity

Status: ready-for-agent

**Phase:** 4. **Blocked by:** 34, which changes the same walk. **Effort:** S–M.

## What to build

Every tick rebuilds `evaluationEdges` (including `functionDefinitions`, which walks `liveEdges` once per visited node), `timedNodes` (scans every node), `brokenReferences` and `topologicalOrder`, even when the Document didn't change. A Node benchmark measured an idle tick at 0.9 ms for 172 nodes and 11.3 ms for 1,032. Memoise these per Document identity, or per `document.edges` / `document.nodes` identity where only one matters, now that Phase 1 keeps those identities stable across position-only edits. A Clock tick on an unchanged Document reuses everything.

## Acceptance

- [ ] Results are unchanged (34's oracle tests and existing evaluator tests).
- [ ] Counter test: a Clock tick with no Document change calls none of the rebuilders; a position-only move rebuilds nothing that depends only on edges.
- [ ] The benchmark (172 / 1,032 nodes) is re-run, with idle tick before/after recorded here.
- [ ] `npm test`, `git diff --check`.

## Comments
