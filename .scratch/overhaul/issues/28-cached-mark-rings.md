# 28: Cached rings and pair results for `intersections`

Status: ready-for-agent

**Phase:** 3 (mark geometry). **Effort:** M.

## What to build

`components/intersections/intersections.js` flattens every mark's rings, unions multi-ring shapes and clips every overlapping pair on every evaluation. That is about 4–6 ms per node, and nearly all of the 130–260 ms first evaluation on the intersect Documents (perf audit item 3).

1. **Ring cache in `core/mark-rings.js`:** a module-level `WeakMap` from mark object to `{ step → { rings, bbox, geometry } }`. Phase 1 keeps output identities stable for nodes that didn't re-evaluate, so an unchanged upstream mark hits the cache. Group transforms are baked in from the parent group, so cache per (mark, transform). Key it on the top-level mark you are given, not on the children.
2. **Pair cache in the node's `context.resource`:** key = (shape A identity, shape B identity, precision) → clipped rings. Keep only the entries used in the latest evaluation, so it can't grow without limit. Colour assignment (`next()`) stays in output order and is applied after lookup, so cached geometry never holds a fill.

Moving the work to a worker is out of scope. `union` (27) and `ribbon-geometry` share `markShapes` and get the ring cache for free.

## Acceptance

- [ ] Output is identical to the uncached version (deep-equal) across the `wg-intersect-*` Documents' saved inputs and randomized edits: move one mark, change precision, reorder, add/remove marks, change group transforms.
- [ ] Counter test: re-evaluating with one changed mark among N clips only pairs that involve that mark.
- [ ] A new mark object with equal content still computes correctly (a cache miss is fine); a mark mutated in place is not supported, and that is documented.
- [ ] Same-session before/after: first evaluation and a path scrub on `wg-intersect-layouts` (ticket 33 harness workload).
- [ ] `npm test`, `git diff --check`.

## Comments
