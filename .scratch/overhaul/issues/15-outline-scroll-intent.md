# 15: Scroll the Outline only when the selected node changes

Status: done (hand checks approved 2026-11-10)

**Blocked by:** 14 for final browser acceptance. **Effort:** S.

## Problem and policy

The scroll effect in `app/outline.js` reads `groups()` as well as selection. Model recomputation can therefore schedule scrollIntoView even when the user did not change selection. Phase 2 already stabilizes selected-ID lists; preserve that work rather than diagnosing all pan updates as still broad.

Derive the last selected ID as a primitive equality-checked memo. Auto-reveal only when that ID changes and a matching visible row exists. Do not auto-unfold groups or change Spotlight just to reveal a row. If the selected ID has no current row, do nothing; a later unrelated regroup must not initiate another reveal. Preserve current click behaviour—suppressing scroll specifically for Outline-origin clicks is not required here.

## Acceptance

- [x] Spy/count actual scroll calls: changing the selected node reveals its row after DOM update.
- [x] Keeping the same last selected ID does not scroll during pan/zoom, width resize, folding, regrouping, sorting, unrelated document edits or results updates.
- [x] Manual scrolling stays put through those changes, including long Outlines.
- [x] Empty/deleted selections, rapid selection changes and Outline disposal do not cause exceptions or stale queued reveals.
- [x] No auto-unfolding or ownership regression from ticket 14; full Node/browser checks pass.

## Comments

Planning only. Audit evidence: `../../perf-audit/appendix/selection-findings.md`, finding 2. Test current behaviour because Phase 2 removed some, but not all, invalidation sources.

2026-11-09: Built (after 14). The scroll effect in `app/outline.js` now keys on a primitive `last` memo (last selected ID) via `on(last, ...)`, no longer reads `groups()`. Reveal is queued per change with a ticket, so rapid changes reveal only the last and a disposed Outline (`onCleanup`) never scrolls; no matching row means nothing happens and no later regroup reveals it. No auto-unfold or Spotlight change. Click behaviour unchanged.
Tests: section added to `scripts/check-outline.mjs` spying `Element.prototype.scrollIntoView`: changed selection scrolls exactly its row once; regroup/sort/fold/pan/zoom/viewport resize/unrelated document edit give zero calls; selection outside the Outline and a later regroup that lists it give zero; rapid synchronous selection changes give one reveal of the last; delete/undo of the selected node and mode toggle raise no page errors. With the old dependency on `groups()` restored the regroup assertion fails.
Remains for a human: manual check that scroll position stays put in a genuinely long Outline during pan/zoom/fold/regroup (the automated check counts calls, not pixels), and results-update (animation) stability in a real Document.
