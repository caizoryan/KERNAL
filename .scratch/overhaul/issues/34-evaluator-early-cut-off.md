# 34: Evaluator early cut-off

Status: ready-for-agent

**Phase:** 4 (perf audit item 8). **Blocked by:** 33, for measurement. **Effort:** M.

## What to build

`createEvaluator` in `core/evaluate.js` computes `dirty = downstream(changed, …)` before evaluating, so a node that re-evaluates to the same outputs still re-runs everything after it. A `time` tick re-runs its whole downstream chain every frame. Change `run` so that dirtiness spreads during the topological walk instead:

- A node is evaluated if it is directly changed, or if any source it reads from produced changed outputs in this tick.
- A node's outputs are "unchanged" when each output is identical (`===`), or structurally equal for plain-JSON values under a size bound. Errors and `broken` lists count as part of the outputs.
- Bitmap marks get a fresh `version` every evaluation (ADR 0009), so they never compare equal. Never structurally compare canvases, functions or Handles; Handles compare by identity (see the plan, decision 1). Record in this ticket how often Handles prevent a cut-off on the Clock workload.
- An unchanged node keeps its *previous* result object, so identities stay stable for the Board's readers (Phase 1).

Function calls, Variables and References go through the same `evaluationEdges`. `invalidate` and the Clock's timed nodes still mark nodes directly changed.

## Acceptance

- [ ] An oracle test against the old behaviour (a full re-run, or the pre-change `run` behind a flag, used only by tests): results deep-equal over every test Document and randomized edit sequences, covering:
  - Clock ticks;
  - function calls;
  - Variables;
  - References going live or broken;
  - errors carrying last outputs;
  - pass-through;
  - cycles.
- [ ] Counter test: in a chain `time → clamp (saturated) → expensive`, the expensive node isn't called once the clamp's output stops changing.
- [ ] On the Clock workload (33), transforms per tick and tick ms are recorded before/after. The large-Document drag and pan profiles do not regress.
- [ ] `npm test`, `npm run test:board`, `git diff --check`.

## Comments
