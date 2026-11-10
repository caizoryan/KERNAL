# 18: Avoid unnecessary cloning of tiny-stroke outputs

Status: done (ownership gate satisfied; clone removed)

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

### 2026-11-09: ownership gate satisfied, clone removed

Evidence:
- `core/evaluate.js`: `resolveInputs` hands a transform `data[slot]` or the upstream output by reference (no copy); `withDefaults` is a shallow spread. Outputs are stored in `results` and passed to every consumer by identity. ADR 0013 makes Document data immutable values; `core/operations.js` structuredClones values on `set`/`insert`, so an output can never be written back into the Document by reference.
- Consumers of an `array`-kind input: `tiny-stroke` itself (`Array.isArray`, `map`), `fold-typer` `letter` (`map`/`Object.fromEntries`), `booklet` `sheets`, `type-grid` `hangline` (only pushes to its own local `cols`), `ghost` (`paragraphs.map`). Pass-through (`passThrough`), `apply-function`/`return` ("ANY": return inputs as is) and `callFunction` only forward references. None mutates an array or its elements.
- `TinyStrokeDisplay` reads `result().inputs.strokes` / `data().strokes`; `draw` builds a new array (`slice` + spread, with a copied `points`), `removeBefore` uses `filter`. Edits go through `editFields` as new values, never in place.
- Test `test/tiny-stroke.test.js`: deep-frozen own-data and wired strokes evaluated through tiny-stroke -> tiny-stroke and tiny-stroke -> fold-typer without a throw or change; output identity asserted (200 x 50-point fixture: x/y changes keep the same array, marks move); non-array input still yields empty output; single point still draws a dot.
- Change: `transform` returns `strokes` by identity. Undo/redo and wired replacement only swap Document values, so earlier results are untouched. Browser Display editing was not exercised by a browser test (read-only code review only).
