# 03: The evaluator stays quiet when nothing changed

**What to build:** The evaluator's `tick()` (`core/evaluate.js:72`) calls `onResults` with a fresh results object on every tick, even when no node was dirty, which makes the Board re-lay-out every Edge after a position-only move, the server echo and idle ticks (perf audit finding 2). Skip `onResults` when a tick evaluated nothing. Also let `changedNodes` (`core/evaluate.js:121`) use identity: skip the Edge comparison when `before.edges === after.edges`, and the functions comparison when `before.functions === after.functions`. Today it stringifies every Edge on every tick. Spec: `.scratch/overhaul/spec.md` (Phase 1).

**Blocked by:** None (can start immediately). The identity shortcuts only pay off once 02 lands, but are correct without it.

**Status:** ready-for-agent

- [x] A tick after a change that dirties no node (moving a node on the Board, an equal Document under new identities) does not call `onResults`
- [x] The first tick, a Component reload, a Clock time change that reaches a timed node, and an `invalidate` still call it
- [x] A change in which References are broken still reaches the results, even when no Transform re-runs
- [x] Results of nodes that did not re-evaluate keep their identity across ticks (already so; add a test)
- [x] `changedNodes` gives the same answer as before for every case in `test/evaluate.test.js` and `test/evaluation-semantics.test.js`
- [x] New tests cover the skipped call and both identity shortcuts

## Comments

- Done in `core/evaluate.js`, tests in `test/quiet-evaluator.test.js`. `tick()` returns without `onResults` when no node is dirty (changed set empty after time, stale and `changedNodes`); `evaluated` still advances.
- Only caller of `onResults` is `app/main.js:46` (`setResults` signal): skipping is safe, the signal keeps the last results object and `evaluator.results()` is unchanged. No caller change needed.
- `changedNodes`: `before.functions === after.functions` skips the stringify. With `before.edges === after.edges` the stringify and edge-order work are skipped; it compares only each edge's `standing` (off / live / broken reason) before vs after, and returns at once if no node changed. Stringify of edges is still used when the edges object differs. Also added: a Reference whose reason changes while staying dead (missing to kind) now dirties its node (previously its `broken` entry went stale).
