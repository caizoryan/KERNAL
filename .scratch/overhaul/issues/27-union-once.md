# 27: `union` computes its outline once

Status: ready-for-agent

**Phase:** 3. **Blocked by:** 26 (where `markBounds` lives). **Effort:** S.

## What to build

`components/union.js` has two avoidable costs (perf audit item 6):

- The Handle's `bounds()` calls `boundsOf(current())`, which runs `outline()` (a full `polygonClipping.union`) again on every drag update, repeating what the transform just did.
- The transform re-unions when only `x`/`y` change.

Fixes:

1. **Handle bounds:** take the box from the merged outline the transform already made. Read it from the latest result's mark rather than recomputing it, and offset it by the live `x`/`y` during a move.
2. **Transform:** keep the last `{ marks, precision } → d` in `context.resource`, so a change to `x`/`y` or style reuses `d`. Compare marks element by element; image marks have no rings and don't matter here.

## Acceptance

- [ ] Counter test: a drag of 50 steps runs `polygonClipping.union` 0 times beyond what evaluations need. An x/y-only edit runs 0 unions; a marks or precision change runs 1.
- [ ] The Handle box matches the old box exactly for a set of shapes, including holes and transformed groups.
- [ ] `npm test`, `npm run test:board`, `git diff --check`.

## Comments
