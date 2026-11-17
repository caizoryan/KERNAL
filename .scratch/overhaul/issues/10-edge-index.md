# 10: An Edge index: what feeds each input

**What to build:** Several readers each scan every Edge to answer a question about one node. The Board's per-node `connected` and `references` (`app/board.js:842`–`844`) cost 73 ms and 71 ms on load of `wg-third-doorway` (perf audit finding 1); `outgoing` (`app/board.js:224`) scans per Display; the Inspector scans per field (`core/inspector.js:49`, `app/inspector.js:27`, `:47`); `focusSet` (`core/focus.js:17`) filters all Edges once per node it walks. Three of them also restate the rule "the last unmuted Edge that is not a broken Reference wins" instead of asking Evaluation (architecture candidate 7). Build one DOM-free index in `core/`, beside `evaluationEdges`: built once per Document and results, it answers, per node, the Edges in and out by input and output, and per input which Edge it honours and why a Reference into it is broken. Spec: `.scratch/overhaul/spec.md` (Phase 2 design, module 2).

**Blocked by:** 02 (so the index can be kept while `document.edges` keeps its identity)

**Status:** done (hand checks approved 2026-11-10)

- [x] Building the index is one pass over the Edges; a lookup does not scan
- [x] The honoured-Edge rule is stated once, and agrees with Evaluation for muted Edges, broken References (missing, kind) and Edge order (`test/broken-references.test.js`, `test/reference-edges.test.js`, `test/evaluation-semantics.test.js` pass unchanged)
- [x] The Board's `connected`, `references` and `outgoing`, the Inspector's rows and connections, and `focusSet` read from it; `inputEdges` in `core/inspector.js` is gone or private to it
- [x] The Board model rebuilds it only when `document.edges`, the nodes' ids or the broken lists change, not on a node move
- [x] Focus behaves as today, including that it counts muted Edges and ignores Variables and Function calls. Whether it should is an open question for the maintainer, not part of this ticket
- [x] Node tests cover the index through its interface
- [x] Load time of `wg-third-doorway` and the time spent in `connected` and `references` are recorded under Comments

## Comments

2026-11-09 implementation in progress: `core/edge-index.js` supplies ordered incoming/outgoing and per-port entries, feeding/broken lookups and Focus adjacency. Board and Inspector share a memo keyed by Edges, node ids and broken lists; DOM-free Inspector and Focus retain standalone defaults. Added `test/edge-index.test.js`; `npm test` passed 580 tests. Evaluation still has its own liveness logic, and the precise honoured-edge rule has not been unified with Evaluation. Load timing and manual acceptance were not measured; all acceptance boxes remain open.

Phase 2 completion follow-up: `core/edge-rule.js` now supplies the connection eligibility rule to Evaluation and the index. Ordered callers preserve last-live-Edge scalar semantics and collection order. `test/edge-index.test.js` compares index winners and scalar values to actual Evaluation under forward/reversed Edge order, muted Edges and missing/kind-broken References; the existing evaluation/reference suites pass unchanged. Board connected/references/outgoing, Inspector fields/connections and Focus use the index. The Board model only invalidates it for Edge identity, node ids or changed broken lists; the reactive test proves node moves and value-only Results preserve it. Focus still counts muted Edges and ignores Variables/Function calls.

Final harness load on `wg-third-doorway`: ready **1,386 ms**, first render **1,534 ms**, settled **1,547 ms** (includes Component loading and ~459 ms of Evaluation). A separate instrumented load summed **0.9 ms / 1,911 connected calls** and **1.0 ms / 1,911 references calls**. These include timing-call overhead and are observations, not a same-run CPU attribution comparison. Reproduction script and raw costs: `../profiling/phase-2-index-load.mjs` / `.json`; full profiling context: [../after-phase-2.md](../after-phase-2.md).

Current automated acceptance: `npm test` **608 passed, 0 failed, 0 skipped**; `npm run test:board` passed the actual Chrome/two-tab handler checks with no page errors. `git diff --check` passed. Independent review and the explicitly unchecked human acceptance items remain open. Current measurements and limitations are consolidated in [../after-phase-2.md](../after-phase-2.md).
