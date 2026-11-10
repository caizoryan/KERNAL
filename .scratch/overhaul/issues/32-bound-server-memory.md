# 32: Bound the server's Log and undo memory

Status: needs-info

**Phase:** 4. **Blocked by:** policy decision. **Effort:** S–M.

## Question

`server/document-service.js` keeps every Log entry, with its `inverse`, in memory for each open Document. The undo and redo stacks are derived from the whole Log by `track`, so they survive a restart (ADR 0007). Choose one:

- **(a) Recommended:** keep the Log on disk in full. In memory, keep the last N entries (suggestion: 200, enough for subscribe's `RECENT` slice and `get_log` defaults) plus the undo/redo stacks, capped at a maximum undo depth (suggestion: 1,000). Older Log entries are read from disk when asked for.
- **(b)** Cap the in-memory Log only; undo stays unbounded. This doesn't really bound memory.

The answer also covers whether the undo cap applies after a restart. It must, so undo gives the same answer before and after a restart.

## Acceptance after decision

- [ ] Memory per open Document is bounded by the chosen constants (test: 5,000 transactions, then check in-memory Log/stack sizes).
- [ ] Undo/redo past the cap gives "nothing to undo"; before and after a restart, the stacks are equal.
- [ ] `get_log` and subscribe still return the right entries, including ones older than the in-memory tail.
- [ ] `test/document-service.test.js` passes; `npm test`, `git diff --check`.

## Comments
