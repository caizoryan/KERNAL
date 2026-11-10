# 29: One way to finish a Transaction

Status: ready-for-agent

**Phase:** 4 (architecture candidate 6). **Effort:** S. **Plan:** [phase-4-plan.md](../phase-4-plan.md).

## What to build

Edit builders in `core/edits.js` each append `...emptiedTies(document, operations)` by hand: add-on-connections, replace, merge, delete nodes, the remove-set in the shared removal helper, untie, and delete edges. A builder that forgets it leaves a Tie that belongs to no Edge (ADR 0010). Add one exported `finish(document, operations)` (or `transaction(document, name, operations)`) that applies every Transaction-wide clean-up. Today that clean-up is emptied Ties. Make every builder return through it. `emptiedTies` stops being called anywhere else.

## Acceptance

- [ ] No builder appends `emptiedTies` itself.
- [ ] Invariant test: for every exported builder, over a set of fixture Documents with Ties, applying the result leaves no Tie with zero Edges and no Edge listing a missing Tie.
- [ ] Existing edits/Tie tests pass unchanged. `npm test`, `git diff --check`.

## Comments
