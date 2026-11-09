# 10: An Edge index: what feeds each input

**What to build:** Several readers each scan every Edge to answer a question about one node. The Board's per-node `connected` and `references` (`app/board.js:842`–`844`) cost 73 ms and 71 ms on load of `wg-third-doorway` (perf audit finding 1); `outgoing` (`app/board.js:224`) scans per Display; the Inspector scans per field (`core/inspector.js:49`, `app/inspector.js:27`, `:47`); `focusSet` (`core/focus.js:17`) filters all Edges once per node it walks. Three of them also restate the rule "the last unmuted Edge that is not a broken Reference wins" instead of asking Evaluation (architecture candidate 7). Build one DOM-free index in `core/`, beside `evaluationEdges`: built once per Document and results, it answers, per node, the Edges in and out by input and output, and per input which Edge it honours and why a Reference into it is broken. Spec: `.scratch/overhaul/spec.md` (Phase 2 design, module 2).

**Blocked by:** 02 (so the index can be kept while `document.edges` keeps its identity)

**Status:** ready-for-agent

- [ ] Building the index is one pass over the Edges; a lookup does not scan
- [ ] The honoured-Edge rule is stated once, and agrees with Evaluation for muted Edges, broken References (missing, kind) and Edge order (`test/broken-references.test.js`, `test/reference-edges.test.js`, `test/evaluation-semantics.test.js` pass unchanged)
- [ ] The Board's `connected`, `references` and `outgoing`, the Inspector's rows and connections, and `focusSet` read from it; `inputEdges` in `core/inspector.js` is gone or private to it
- [ ] The Board model rebuilds it only when `document.edges`, the nodes' ids or the broken lists change, not on a node move
- [ ] Focus behaves as today, including that it counts muted Edges and ignores Variables and Function calls. Whether it should is an open question for the maintainer, not part of this ticket
- [ ] Node tests cover the index through its interface
- [ ] Load time of `wg-third-doorway` and the time spent in `connected` and `references` are recorded under Comments

## Comments
