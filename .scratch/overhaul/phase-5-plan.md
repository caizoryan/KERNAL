# Phase 5: standalone correctness and bounded-cost fixes

Status: needs-triage

## Goal

Fix the user-visible Outline failure first, then remove avoidable allocations and bound pathological Component work. This phase does not depend on Phases 3–4. This is a plan only; no implementation or new measurements are claimed here.

Phase 2 implemented selection transitions, action visibility and lifecycle handling, but did **not** fix the Outline's nested Show/For ownership bug. The current `app/outline.js` still contains both vulnerable list constructions. Phase 2's browser checks cover selection interactions and remote lifecycle interleavings, not repeated Outline topology changes. Extend that harness rather than treating its existing pass as coverage of this defect.

## Scope and order

| Order | Ticket | Scope | Effort | State |
|---|---|---|---|---|
| 1 | [14](issues/14-outline-reactive-lifetime.md) | Fix Outline list lifetime; regression-test repeated Frame/regroup/fold changes; inspect similar constructions | S–M | ready-for-agent |
| 2 | [15](issues/15-outline-scroll-intent.md) | Scroll only for a changed selected node, not group/layout changes | S | ready-for-agent; land after 14 |
| 3 | [16](issues/16-reuse-frame-canvas.md) | Reuse each Frame Display's canvas and keep asynchronous redraws current | S–M | ready-for-agent |
| 4 | [17](issues/17-duotone-colour-context.md) | Reuse the browser colour-parsing context | S | ready-for-agent |
| 5 | [18](issues/18-tiny-stroke-output-sharing.md) | Remove per-evaluation clone only after verifying immutable-output ownership | S | ready-for-agent, with explicit safety gate |
| 6 | [19](issues/19-bound-shader-raster.md) | Bound GL raster dimensions and pixels without changing logical geometry | M | needs-info: budget/oversize policy |
| 7 | [20](issues/20-bound-copy-counts.md) | Define finite count handling and copy limits for repeat/kaleidoscope | S–M | needs-info: count/error policy |
| 8 | [21](issues/21-lens-blur-quality-budget.md) | Measure blur quality/cost and choose a lower-cost policy | M | needs-info: quality/export policy |

14 and 15 are the first delivery slice: reproduce the user's issue, fix it, prove the rows and highlights remain live after repeated changes. Do not defer this slice behind Component work. Tickets 16–18 are independent after that. Tickets 19–21 require bounded decisions before code changes affecting output.

## Already absorbed / deliberately excluded

- Tie design-token caching is already implemented by Phase 2 (`app/tie-tokens.js`); retain its regression tests, do not implement another cache.
- Paper texture caches, union/box Handle geometry and the shared effect stack remain Phase 3. Server/evaluation cut-off remains Phase 4.
- No shared GL context, adaptive-quality infrastructure, document migration or broad renderer rewrite in this phase.
- Budget enforcement in 19 must be reusable by Phase 3; do not duplicate seven effect runtimes as part of it.

## Decisions to settle before 19–21

1. **Oversized shader renders:** choose total pixel and dimension budgets, and whether oversize requests downsample or fail visibly. Recommendation: aspect-preserving downsampling with effective scale exposed to pixel-space uniforms, hardware limits always enforced. Preview/export semantics must be explicit; current effects produce raster outputs, so this may affect exported artwork too.
2. **Copy counts:** choose a finite maximum and whether over-limit inputs clamp or produce an evaluator error. Recommendation: preserve valid counts and make exceeding the budget visible rather than silently changing compositions. Inventory existing Documents before choosing the threshold. Per-node caps do not bound nested multiplicative graphs; do not claim otherwise.
3. **Lens blur:** retain 128-sample existing output until quality comparisons support a change. Compare 32/64/128 samples; decide whether lower quality is opt-in or only an interactive preview. A preview-only policy needs a reliable final-render boundary, which must not be invented ad hoc inside the Component.

## Validation and acceptance

For every slice: targeted regression first where practical; full `npm test`; `npm run test:board` for browser-affecting work; `git diff --check`. Keep previous phase's selection and channel tests passing. Add browser checks where ownership/DOM/GPU behaviour cannot be established by plain Node tests.

Use disposable Document copies. Do not change real `documents/`, unrelated scratch assets or `old/`. Existing user Document modifications are not part of Phase 5.

- **Outline:** repeat Frame switches, changes to group sets and row counts, group/sort toggles, fold/unfold, empty→nonempty transitions and rename/delete/undo. Compare actual rendered row IDs with the core model; click current rows and assert shared selection and highlights, including embedded Display interactivity. Scroll must stay put during unrelated changes. Include regression sequences, not just single clicks.
- **Allocations:** count canvas creation per Display/parser lifetime; do not substitute timing noise for proof of reuse. Verify delayed image/font callbacks never redraw obsolete marks or disposed Displays.
- **Quality/safety:** test non-finite and oversized inputs, multiple aspect ratios, effective pixel-space uniforms and default visual equivalence. Use real Chrome/GPU for GL correctness and before/after images.
- **Performance:** record same-session before/after for representative affected workloads (Frame animation, blur scrub, repeated named-colour evaluation, large stroke arrays). Keep instrumentation passes separate from headline timing; report allocations, pixels and quality alongside latency. Reuse the profiling harness, but do not present title-drag results as evidence of shader or allocation improvements.

## Exit criteria

1. The Outline failure has a browser regression that fails on the old code and passes after repeated transitions; manual Board/Outline/Inspector agreement is checked.
2. Tickets 16–18 either demonstrate safe allocation reduction or record why the proposed optimization is unsafe; no ownership contract is weakened silently.
3. Accepted policies for 19–21 are tested and measured, or those tickets remain explicitly deferred—not called complete.
4. Human visual/gesture checks and remaining quality decisions are recorded separately from automated evidence.

## Comments

Plan based on current source inspection and the retained audit in `../perf-audit/appendix/selection-findings.md`. The Outline disposal root cause and prior fix verification are historical audit evidence, not a new reproduction run. Numbering continues the existing overhaul tickets (01–13).
