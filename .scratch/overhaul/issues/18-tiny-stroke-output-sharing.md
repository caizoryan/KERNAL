# 18: Avoid unnecessary cloning of tiny-stroke outputs

Status: ready-for-agent

**Blocked by:** ownership safety check below. **Effort:** S.

## Build and safety gate

`components/tiny-stroke/tiny-stroke.js:transform` structuredClones the entire strokes array on every evaluation, even when only x/y changed. Inspect ADRs, evaluator input/output ownership, downstream transforms and TinyStrokeDisplay edit paths before removing that isolation. Outputs and Document data may be shared only if consumers treat them as immutable.

Preferred minimal change: return the strokes input by identity if the immutable-value contract actually permits it. Never memoize by array identity over mutable data or mutate upstream outputs. If consumers mutate strokes, fix the bounded ownership violation with tests or retain the clone and document why this ticket cannot safely land. Do not declare a risky deletion an optimization success.

## Acceptance

- [ ] Deep-frozen own-data and wired strokes work through transform and downstream consumers without mutation.
- [ ] Drawing/editing, insertion order, undo/redo and wired-input replacement do not alter prior results, upstream nodes or saved Document values.
- [ ] x/y-only updates avoid cloning stroke arrays while marks move correctly; demonstrate identity/allocation behaviour on a large stroke fixture.
- [ ] Invalid/non-array input retains empty-output behaviour; single-point strokes and line styling remain correct.
- [ ] Actual Display editing integration and full suite pass; record whether the ownership gate was satisfied or clone retained.

## Comments

Planning only. This is not permission to weaken immutable-operation or undo contracts introduced in Phase 1.
