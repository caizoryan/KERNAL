# 01: Evaluation results carry resolved inputs and wired fields

**What to build:** Each node's evaluation result says what its Transform received (its resolved inputs: edge- or variable-fed values where wired, node data otherwise) and which input slots are wired. These stay derived, never part of the Document. Agents see them through the existing result inspection. This is the groundwork the Inspector's read-only wired rows, the previews and Handles' wired-field locking all read. Spec: `.scratch/handles-inspector-displays/spec.md`.

**Blocked by:** None (can start immediately)

**Status:** resolved

- [x] A node's result includes its resolved inputs, equal to what its Transform received
- [x] A node's result includes the set of input slots fed by an edge or a variable
- [x] Nodes with errors, function calls and variable readers still produce sensible results (no crash; wired set empty or correct)
- [x] Every existing evaluation test and every reference document still passes unchanged
- [x] Node `--test` tests cover a circle with a wired `radius`: resolved `radius` is the received value, `radius` is in the wired set, `x` is not
- [x] An agent inspecting a node's result sees the resolved inputs and wired set

## Answer

Implemented on branch `handles-inspector-displays`.
