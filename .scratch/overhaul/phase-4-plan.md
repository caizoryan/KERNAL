# Phase 4: Evaluation cut-off and server

Status: needs-triage

## Goal

Make the evaluator stop at a node whose output did not change. Give the server's Document channel a module that can be tested. Bound the server's memory. Make finishing a Transaction one call. On today's Documents most of this is structural rather than a lag fix. The exception is Clock-driven chains, which nobody has profiled yet. This is a plan only; no implementation or new measurements are claimed.

## What is there today (2026-11-09 source reading)

- **Evaluator.** `core/evaluate.js` `createEvaluator` computes `dirty = downstream(changed, …)` up front, then `run` re-evaluates every dirty node in topological order. A node that comes out with the same value still has its whole downstream re-run. Each tick also rebuilds `evaluationEdges`, `timedNodes` (a scan of every node) and the topological order from scratch. That is why an idle tick grows faster than linearly: 0.9 ms at 172 nodes, 11.3 ms at 1,032.
- **Server channel.** All the websocket dispatch lives inline in `server/main.js:156`–`212`, and that module calls `listen` when it is imported, so no test can load it. `channels`/`broadcast` are module globals there too.
- **Headless pages.** `server/headless.js` opens one hidden page per Document for agent screenshots and results, and closes it only on browser disconnect or service close. From then on, that hidden client re-evaluates every later edit.
- **Memory.** `document-service.js` keeps every Log entry (with its `inverse`) in memory forever. The undo and redo stacks are derived from the full Log by `track`, so that undo survives a restart (ADR 0007).
- **Transactions.** Seven edit builders in `core/edits.js` each append `...emptiedTies(document, operations)` by hand (lines 66, 113, 175, 219, 366, 390, plus the remove-set at 253). A new builder that forgets it leaves Ties that belong to no Edge.

## Tickets

| Order | Ticket | Scope | Effort | State |
|---|---|---|---|---|
| 1 | [29](issues/29-finish-a-transaction.md) | One `finish(document, operations)` used by every edit builder; an invariant test over all of them | S | ready-for-agent |
| 2 | [30](issues/30-document-channel-module.md) | Move websocket dispatch into `server/document-channel.js`, testable with fake sockets | M | ready-for-agent |
| 3 | [31](issues/31-close-idle-headless-pages.md) | Close a headless page after it has been idle | S | ready-for-agent; after 30 (default idle time decided in ticket) |
| 4 | [32](issues/32-bound-server-memory.md) | Bound the in-memory Log and the undo depth | S–M | needs-info: undo depth and Log tail size |
| 5 | [33](issues/33-clock-profile.md) | Profiling workload: Clock playback through a time-driven chain | S | ready-for-agent (shared with Phase 3) |
| 6 | [34](issues/34-evaluator-early-cut-off.md) | Early cut-off: a node whose outputs are unchanged doesn't dirty its downstream | M | ready-for-agent; after 33 |
| 7 | [35](issues/35-evaluator-bookkeeping.md) | Cache edges, timed nodes and topological order per Document identity | S–M | ready-for-agent; after 34 |

29 is independent; it can happen whenever `core/edits.js` is open. 30→31→32 is the server chain. 33→34→35 is the evaluator chain. The two chains share no files and can run as separate sessions.

## Key design decisions (recommended, change in the ticket if wrong)

1. **What counts as "unchanged" (34).** Compare each output by identity first. If identity differs, compare structurally, but only for values that are plain JSON (numbers, strings, booleans, plain arrays and objects) and below a size bound. Never compare canvases or functions structurally:
   - A bitmap mark has a fresh `version` every evaluation (ADR 0009), so a GL effect never cuts off. That is correct, because its pixels changed in place.
   - Handles are closures (ADR 0008), so an output that carries a `handle` compares by identity and almost never cuts off. The ticket must decide whether a node's `handle` takes part in the comparison or is carried separately. The recommendation is that it takes part, which is safe and simple, and to measure how often that prevents a cut-off.
   - Errors and `broken` lists count as outputs.
2. **Where the cut-off happens.** `run` decides dirtiness in topological order: a node is dirty if it changed itself or one of its inputs' sources produced a changed output in this tick. That replaces the up-front `downstream()` set. Function calls and Variables follow the same edges `evaluationEdges` already produces.
3. **Headless idle time (31).** The recommended default is 60 s since the last agent request, then the page closes; the next `ensure` reopens it. It is a constructor option, so tests can use a fake clock.
4. **Memory bound (32), needs a decision.** Two options:
   - **(a)** Keep the whole Log on disk, keep only the tail plus the undo/redo stacks in memory, and cap undo depth (suggestion: 1,000 per Document). Older entries are read from disk when `get_log` asks for them.
   - **(b)** Cap the Log in memory only and leave undo unbounded.

   (a) bounds memory for real; (b) doesn't. The undo stack, which is derived from the Log, must give the same answer before and after a restart.

## Validation

- **Evaluator:** conformance tests comparing results with and without cut-off, using the cut-off-disabled evaluator as the oracle, over every test Document and over random edit sequences. Cover Clock ticks, function calls, Variables, References going live or broken, errors that keep their last outputs, and pass-through. Add counters for transforms called per tick. Measure on the Clock workload from 33 and on `wg-third-doorway` before and after.
- **Server:** channel tests with fake sockets for subscribe, transaction, undo, redo, rename broadcast, a rejected transaction and close. `test/document-service.test.js` stays green. The restart test reloads from disk and compares undo/redo stacks. The existing `npm run test:board` two-tab checks pass unchanged.
- `npm test`, `git diff --check`; disposable Documents only; never `old/`.

## Exit criteria

1. On the Clock workload, nodes downstream of an unchanged output are not re-evaluated (counted), and results match the oracle.
2. `server/main.js` only wires modules together; the channel has its own tests.
3. A headless page doesn't keep re-evaluating after agents stop asking, and server memory per Document is bounded by a documented policy.
4. No edit builder appends `emptiedTies` by hand, and an invariant test covers every builder.
