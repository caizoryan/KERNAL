# Phase 2: implementation and automated acceptance

Branch: `woodgreen`, uncommitted working tree based on `02ccdbd`. No commits or staged files. This replaces the earlier 589-test partial-extraction status; historical comments in tickets describe earlier intermediate trees, not the current implementation.

## Verdict

**The Phase 2 implementation and automated checks are complete; independent review and human visual/gesture acceptance remain open.** Tickets [08](issues/08-view-state-in-parts.md)–[13](issues/13-board-decisions-tested.md) are `ready-for-human`, with manual boxes deliberately unchecked.

The Phase 2 pan exit target is demonstrated in the retained runs: on `wg-third-doorway`, median pan cost is **6.7 ms** versus **13.1 ms** on a fresh `02ccdbd` archive, with **21 versus 3,789 Solid computations per move**. This is below the spec's earlier 9–10 ms reference, not a guarantee that every pan sample is below 10 ms: the measured maximum is 20.8 ms.

The stronger Phase 1 aspiration—large-Document drag costing the same as the 16-node Document—is **not fully met**: drag is 6.6 versus 5.3 ms median, with 425 versus 153 computations/move. Local release still has an 18.4 ms sample on the large Document. Do not describe this as constant-cost editing or universal hitch elimination.

## Implemented seams

- **View transitions and reactive model (08):** `core/view-state.js` owns named pure pan, zoom-about-point, pick/select, mode, level, Focus, pin/unpin, Spotlight/lock, panel, Outline and per-node settings transitions. `app/board-model.js` wires equality-checked View parts and independently stable selection lists to Board consumers. It also owns the shared Edge-index memo. Board, Outline and Frame handlers no longer spread whole View state.
- **Picking (09):** `pickSelection`/`pickIntent` centralize replacement, toggling, additive regions and surface-specific modifier rules. An already-selected title retains its multi-selection on press; only a click release narrows it, including pinned titles. A drag retains participants. Shift-empty preserves selection; Shift-region adds; Outline Command toggles; Outline/Frame Shift preserves Edges/Ties. Existing Edge/Tie pick details and Title modifier precedence have regression tests. `GLOSSARY.md` reflects the decided behaviour.
- **Edge index (10):** `core/edge-index.js` replaces per-node/per-field Edge scans in Board, Inspector and Focus. `core/edge-rule.js` shares connection eligibility with Evaluation; conformance tests compare ordered winners and actual evaluated values for muted Edges, missing/kind-broken References and reversed Edge order. The index is invalidated by Edge identity, node ids and broken lists, not position-only edits or ordinary output-value changes. Focus retains its existing muted-Edge and wireless-relation semantics.
- **Incremental layout (11):** `core/board-layout.js` owns visibility, positions and ports. `app/board-routes.js` equality-checks per-node port geometry and routes independent Tie-connected components. An untied Edge is independent; Tie chains/cycles are solved together because slots can depend recursively on earlier slots. Per-route/per-Tie accessors isolate unrelated render bindings. Normal pan routes nothing; pinned pan reaches only affected components; value-only Results route nothing. `app/tie-tokens.js` caches tokens until a root theme-attribute change or stylesheet load.
- **Selection lifecycle and actions (12):** the channel prunes ids actually removed by another viewer's confirmed transaction, after rename reconciliation and batched with Document publication. Confirmed before/after values from `core/optimistic-document.js` prevent local pending deletes/previews from being mistaken for remote deletion. Local undo and rename behaviour is preserved. One actionable-node memo means **Board-visible OR listed in the tune Outline**, excluding Focus/view-level-hidden nodes outside tune. Tune still sets Focus/level aside; folding an Outline group does not remove its model membership. Delete, group, ungroup, copy, duplicate, pin, nudge and pass-through use that memo.
- **Remaining Board decisions (13):** region overlap/route/Tie catching, paste placement/cascade, Spotlight scale, resize, zoom/pan/grid arithmetic and Tie hit/hint decisions are DOM-free. `core/nudge-run.js` accumulates one edit gesture; `app/nudge-controller.js` wires quiet timeout, selection/mode changes and disposal to its lifetime. Board maps events to these decisions and edits. `app/board.js` is 1,289 lines versus HEAD's 1,424; its `Board()` section is 821 versus 928 lines (including trailing blank). DOM measurement, rendering and pointer/event lifecycle remain in the browser layer.

## Automated evidence

Latest resumed validation:

- `npm test`: **608 tests passed, 0 failed, 0 skipped** (3,528.643875 ms in the latest run).
- `npm run test:board`: **passed**, no page errors. The defined script runs `scripts/check-board-model.mjs`; there is no `check:board-model` npm alias.
- `git diff --check`: passed.
- `git diff --cached --name-only`: empty. Nothing is staged.

Tests are not limited to extracted helpers:

- `test/board-model.test.js` drives 50 pans through the vendored Solid client runtime and proves all non-pan parts, selection consumers and the index remain quiet.
- `test/board-routes.test.js` counts actual reactive routing and unrelated Edge render notifications; it covers node moves, pinned/unpinned pan, value-only Results, Tie moves, topology removal and chained/cyclic conformance with whole-graph `tieLayout`.
- `test/channel-selection.test.js` drives the actual channel with socket messages through remote node/Edge/Tie deletion/undo, rename, local delete/echo/undo and unrelated remote edits.
- `test/nudge-controller.test.js` drives actual Solid mode/selection signals, the real edit gesture and optimistic Document using a fake timer. Repeated previews commit once on quiet, selection change, mode change or disposal; Shift steps by ten.
- `test/view-transitions.test.js`, `test/edge-index.test.js`, `test/board-layout.test.js`, `test/board-tie-gestures.test.js`, `test/tie-tokens.test.js`, `test/pick-selection.test.js` and `test/nudge-run.test.js` cover pure decisions, evaluator conformance and token caching. Existing reference/evaluation/Tie tests pass unchanged in the full run.
- `npm run test:board` launches an isolated server with disposable documents and two real Chrome tabs. It exercises actual title press/release/drag, pinned release, Shift-empty/region, Outline Command, Frame Shift, all eight named actions' actionable-selection behaviour, mode-change nudge commit, remote deletion/undo, local/remote rename and permanent Spotlight exit when a Frame changes Component.

## Independent-review P1 resolution: deferred title release

Independent review found one P1 and no other defects: a title press captured the release selection, so a remote rename/deletion received while the pointer was held could be overwritten by pointerup, including on pinned titles. This is fixed by capturing the equality-checked selection memo **after** the press transition and permitting the pure `deferredPickSelection` decision to narrow only while that selection token is unchanged. Remote lifecycle reconciliation or another selection change invalidates the deferred selection; unrelated View updates retain the memo and ordinary narrowing still works. Both pinned and normal paths share this guard.

Regression evidence: the added two-tab browser cases failed before the fix with `normal release preserves remote rename` (actual `['a']`, expected `['renamed-a', 'b']`). They now pass remote rename and remote deletion while holding the pointer, each on normal and pinned titles. Rename undo still follows the selection; undoing a remote deletion after release does not reselect the deleted id. Existing ordinary release narrowing and multi-node drag assertions continue to pass. A new Node test covers unchanged, renamed, pruned, repicked and restored-selection tokens. Latest validation is **608/608** Node tests plus passing `npm run test:board` with no page errors; `git diff --check` passes. The P1 fix is ready for reviewer confirmation; human visual/gesture acceptance remains open.

## Profiling

Read [scripts/profiling/README.md](../../scripts/profiling/README.md). All runs used disposable Document copies and non-concurrent servers; `documents/` was not written. Chrome reported **ANGLE Metal / Apple M5**. Headline runs used the normal harness without CPU profiling or node-view binding instrumentation. These retained timings precede the narrow deferred-release review fix; profiling was not rerun for its extra press/release selection-token check. No new performance claim is made for that fix.

Retained artifacts:

- [profiling/phase-2.json](profiling/phase-2.json): current implementation's headline run, originally `/tmp/local-publisher-phase2-final-profile/results-run.json`.
- [profiling/phase-2-head-02ccdbd.json](profiling/phase-2-head-02ccdbd.json): fresh same-session baseline from a disposable `git archive 02ccdbd` checkout, using this checkout's harness/dependencies and copied source Documents.
- [profiling/phase-2-node-view-counters.json](profiling/phase-2-node-view-counters.json): separate `NODE_VIEWS=1` pass, not headline timings.
- [profiling/phase-2-index-load.json](profiling/phase-2-index-load.json) and [its instrumentation script](profiling/phase-2-index-load.mjs): separate load-time callback measurements, not CPU-profile attribution.

| Document / tree | Drag ms median / p95 / max | Inspector scrub ms median / p95 / max | Pan ms median / p95 / max | Solid runs/move drag / scrub / pan |
|---|---|---|---|---|
| wg-chain / `02ccdbd` | 5.2 / 5.8 / 6.1 | 6.9 / 8.0 / 8.4 | 5.8 / 6.6 / 7.1 | 191 / 392 / 211 |
| wg-chain / Phase 2 | 5.3 / 5.9 / 6.2 | 6.6 / 7.7 / 8.1 | 3.6 / 4.0 / 5.1 | 153 / 283 / 15 |
| wg-third-doorway / `02ccdbd` | 9.9 / 11.1 / 13.0 | 23.9 / 26.1 / 31.8 | 13.1 / 16.6 / 27.3 | 2,482 / 5,031 / 3,789 |
| wg-third-doorway / Phase 2 | 6.6 / 7.5 / 8.4 | 9.2 / 11.9 / 16.8 | 6.7 / 7.9 / 20.8 | 425 / 1,141 / 21 |

Large-Document headline load: **1,386 ms ready / 1,534 ms first render / 1,547 ms settled**, including Component loading and about 459 ms Evaluation. The separately instrumented load measured **0.9 ms summed over 1,911 connected calls** and **1.0 ms over 1,911 references calls**, with no page errors. These callback sums include `performance.now` overhead and are not directly comparable to earlier CPU-sampling attributions.

The node-view counter pass reports only `td-p-window-i0` during the 50-step drag (50 class / 50 style updates), and **no node class/style updates during background or wheel pan**. Reactive tests establish intermediate dependency isolation; these browser counters establish only the instrumented DOM bindings.

Reproduction commands used:

```sh
npm run profile -- wg-chain wg-third-doorway --out /tmp/local-publisher-phase2-final-profile
# BASELINE was an extracted git archive of 02ccdbd, with node_modules linked to this checkout.
npm run profile -- wg-chain wg-third-doorway --repo "$BASELINE" --documents "$PWD/documents" --port 4292 --out /tmp/local-publisher-phase2-head-profile
NODE_VIEWS=1 npm run profile -- wg-third-doorway --out /tmp/local-publisher-phase2-node-view-counters
node .scratch/overhaul/profiling/phase-2-index-load.mjs
```

Limitations: single runs in a shared machine session, not randomized repetitions; timing drift, compositor/event-loop cost and warm caches remain. Computation counts are more stable evidence than absolute timings. Release/echo are single samples, not distributions: large-Document node release was **18.4 ms**, transaction echo **0.2 ms**. This does not solve all rendering, Evaluation or release costs. Historical earlier partial-tree timings remain in ticket comments and must not be substituted for these completed-tree results.

## Still open

- Independent review is required before acceptance; passing worker-provided evidence is not reviewer sign-off.
- Human Tie slot/order/chain visuals and Alt add/untie gestures; Board/Outline/Frame gesture feel; pinned wire alignment under pan/zoom; copy/paste after panning; Spotlight appearance/Handles; two-tab deletion/undo visual confirmation. See [manual-testing.md](manual-testing.md).
- The stronger equal-small/large drag aspiration remains unmet, and pan tails/local release remain as quantified above. Topology changes rebuild route grouping conservatively; the route-isolation assertions specifically cover position changes, pinned/unpinned pan, value-only Results and Tie-dependent components. No additional Phase 2 coding requirement is knowingly left as an extraction placeholder.
- Unrelated untracked screenshots, `.scratch/brand-intersect/` and `.scratch/group-move/` were preserved. `old/` was not edited.
