# Overhaul: performance and architecture, phased

Status: needs-triage

Date: 2026-11-09 · Branch: `woodgreen`

Merges two reviews into one plan:

- the performance and selection audit, [../perf-audit/report.md](../perf-audit/report.md) ("perf N", "selection N" below);
- the architecture review of the same day (seven deepening candidates, "arch N" below, listed at the end).

Order: deep structure first, then easy wins. The audit's timings are taken as given, not re-measured. The cited code in `core/operations.js`, `app/channel.js`, `app/board.js` and `core/evaluate.js` was read and does what the audit says.

## Phases

| Phase | Deep structure | Effort | Perf findings absorbed | Architecture candidates |
|---|---|---|---|---|
| 0 | Keep the measuring stick | S | none | none |
| 1 | Stable identities from edit to screen | M | perf 1 (core), 2 (results), 9 | arch 1 |
| 2 | Board view model | L | perf 1 (edge layout, per-node scans), 2 (view), selection 3–7 | arch 2, arch 7 |
| 3 | Shared modules under Components | M each, 3 parts | perf 3, 4, 5, 6, 10, part of 11 | arch 3, arch 4 |
| 4 | Evaluation cut-off and server | M | perf 8, server items in 11 | arch 5, arch 6 |
| 5 | Standalone easy wins | S each | perf 7, rest of 11, selection 1–2 | none |

## Phase 0: keep the measuring stick (S)

- The profiling harness lives in a temporary session directory (named at the end of `../perf-audit/appendix/profiling-results.md`). Move it into the repo first, so every phase has a before and after number.
- Record the baseline: 26–31 ms per drag move and about 13,500 Solid computations on `wg-third-doorway`.

## Phase 1: stable identities from edit to screen (M)

The largest lag source, and it sits in the same code as the edit gesture.

- **Document apply shares structure.** `applyWithInverse` (`core/operations.js:10`) deep-copies the whole Document with `structuredClone` for every Transaction and every preview. Copy only the path an Operation touches, so untouched nodes and Edges keep their identity.
- **One edit gesture module (arch 1).** It owns set-or-insert, preview and commit. Five copies exist today: `app/board.js:273`, `:286`, `:1254`, `:1267` and `app/inspector.js:150`, over `core/handles.js:62` and `core/inspector.js:106`. It is also the one place that can hand the channel a minimal preview.
- **The channel stops re-deriving.** `show()` (`app/channel.js:39`) re-applies every pending Transaction plus the preview from the confirmed Document on each mouse move. The server echo swaps in an equal Document under new identities (perf 9, the release hitch).
- **The evaluator stays quiet when nothing is dirty.** `tick()` (`core/evaluate.js:72`) calls `onResults` unconditionally.

Exit test: a node drag on the big document costs about what it does on the 16-node one.

**Decided 2026-11-09: structural sharing**, not a Solid store. It stays DOM-free, serves the server and the browser alike, keeps ADR 0001 and 0003 intact, and makes the evaluator's existing `old === node` shortcut work. A store mutates in place, which breaks the evaluator's before/after comparison, fights the confirmed / pending / preview model, makes `core/edits.js`'s `structuredClone` calls throw on proxies, and needs a store module `vendor/solid` does not have. To be recorded as ADR 0013 (ticket 02).

Structural sharing alone is not enough: `document()` is still one signal, so the Board must read through per-id memos (ticket 06).

**Tickets:** `issues/01`–`07`. 01, 02, 03 and 05 can start at once; 04 and 06 need 02; 07 needs all.

### Phase 1 measurement checkpoint

Implementation through ticket 06 was committed on `woodgreen` as `02ccdbd`; manual acceptance remains open. See [after-phase-1.md](after-phase-1.md) for the retained measurements and [manual-testing.md](manual-testing.md) for the handoff.

`wg-third-doorway` drag is now **10.3 ms / 2,482 Solid computations per move**, against the saved baseline's 26.3 ms / 13,211. A fresh old-commit run with the current harness is 47.3 ms / 13,211; absolute timings drifted, so both comparisons are recorded. The small Document is 5.5 ms / 191 computations: **the Phase 1 exit target is not met**. Node class/style counters show only the dragged node updating. The big Document's echo-processing sample drops from 37 ms to 0.4 ms, but local release still costs 18.4 ms.

Phase 2 should take **08 and 10 first, then 11 immediately**, before selection cleanup (09/12/13). Pan is effectively unchanged at 13.3 ms / 3,789 computations in the refreshed comparison. The Edge layout memo accounts for 12.9% of sampled non-idle drag time (plus additional Edge DOM work); Solid propagation and the Inspector's repeated Edge scans are also material. Bring incremental layout forward after the view/index prerequisites; do not treat it as the only remaining cost.

## Phase 2: Board view model (L)

Phase 1 makes the Document stable. This does the same for View state and puts the Board's decisions somewhere testable (`Board()` is one closure, `app/board.js:80`–`1013`, with no tests).

- **View state as separate, equality-checked values.** `current()` builds a new object per call and `selectedNodes()` a new array (`app/board.js:82`–`84`), so a pan re-runs every node effect.
- **One Edge index, asked by everyone (arch 7).** Per-node `connected` and `references` (`app/board.js:842`–`844`) scan all Edges (73 ms and 71 ms on load), and the Inspector scans per field. Derive "what feeds this input" once, from Evaluation.
- **Edge layout reads only what it needs**, instead of the Document, results and view together (`app/board.js:255`).
- **One pick function.** The Board, the Outline and Frames each have their own shift and toggle rules; selection 3–7 are symptoms. Stale ids are pruned from the stored selection here.

Exit test: a pan step on the big document drops well below its current 9–10 ms, and Board behaviour has tests.

### Phase 2 design (2026-11-09)

What the code does today (read, not measured):

- `current()` (`app/board.js:82`) spreads `view()` into a new object on every call, and every part of View state is read through it. So anything that reads the selection, the mode or the pinned nodes also depends on pan and zoom.
- The Edge `layout` memo (`app/board.js:255`) reads `document()`, `results()`, `sizes()`, the level flags and, through `isPinned`, the whole view. A pan step therefore re-lays-out every Edge.
- `visible` (`app/board.js:206`) re-runs `focusSet` on every view change; `focusSet` filters all Edges once per node it walks.
- Selection rules are written per pointer handler: `onTitleDown` (`app/board.js:525`), the background handler (`app/board.js:306`), the Outline's `pick` (`app/outline.js:35`) and the Frame's `selectAt` (`components/frame/frame-display.js:107`).
- The decisions that have no test: what a region catches (`app/board.js:323`–`347`), where a paste lands, a nudge run, zoom about a point, what shows and where.

Shape: three DOM-free modules in `core/`, tested with plain values, and one thin reactive module in `app/` that the Board, the Outline, the Inspector and Frames all read.

1. **View state transitions** (grows `core/view-state.js`). Every change to View state is a named, pure step from one View state to the next: a pick, a pan, a zoom about a point, a mode change, a pin, the Spotlight, a panel. The pick function lives here, as does pruning ids that left the Document.
2. **The Edge index** (in `core/`, beside `evaluationEdges`). Built once per Document: the Edges into and out of each node, by input and output, and for each input which Edge it honours and why a Reference into it is broken. Replaces the per-node scans in the Board, the per-field scans in the Inspector and the per-step filters in `focusSet`.
3. **Board layout** (in `core/`). What shows and where: `shown`, a node's position (grid slot, pin or saved place), its ports, what a region catches, where a paste lands.
4. **The Board model** (`app/`). Wires 1–3 into memos with equality, one per part of View state, so a pan touches only what reads pan. The Board maps events in and renders out.

Risk to watch: this repo's tests cannot load Solid, so module 4 stays untested. Keep it to wiring: any `if` in it belongs in 1–3.

Tickets: `issues/08`–`13`. Order: 08 and 10 first (the deepest, and the pan and load costs), then 11 (after ticket 07's profile), then 09 and 12 (selection), then 13.

Selection behaviours were decided on 2026-11-09 and are recorded in `issues/09` and `issues/12`.

### Phase 2 implementation checkpoint

Tickets 08–13 now have their implementation and automated evidence in the uncommitted `woodgreen` working tree based on `02ccdbd`; independent review and manual acceptance remain open. See [after-phase-2.md](after-phase-2.md) for the current module map, **608 passing Node tests**, real Chrome/two-tab integration checks, retained profiling artifacts and remaining limitations. Earlier partial-extraction comments are historical, not the current status.

The big-Document pan checkpoint is **6.7 ms median / 21 Solid computations per move**, versus **13.1 ms / 3,789** in a fresh same-session `02ccdbd` archive run. Median pan is below the Phase 2 reference target, but the 20.8 ms maximum and 18.4 ms local-release sample remain. The stronger Phase 1 equal-small/large drag aspiration is not fully met (6.6 versus 5.3 ms, 425 versus 153 computations). Human visual/gesture acceptance was approved on 2026-11-10.

## Phase 3: shared modules under Components (three independent parts, M each)

Each fix is made once instead of per Component. Order by what is used most.

Detailed implementation plan: [phase-3-plan.md](phase-3-plan.md), tickets **22–28**. Box-Handle consolidation is mostly done already (group-move work); what remains is splitting `core/handles.js` and `union`/`intersections` geometry caching.

- **Paper scene (arch 4)**, behind ribbon and accordion. The texture cache that never hits (perf 5), the context-loss handler (perf 10) and a lower resolution while orbiting go in one place instead of two.
- **GL effect stack.** Seven effects hand-copy `effectTransform` (perf 11). Fold them back in, then add the pixel budget (perf 4), context-loss handling and, later (L), a shared context (perf 10).
- **Box Handle and mark geometry (arch 3).** The Handle takes its bounds from what the Transform already computed, which removes `union`'s second union per drag (perf 6). Cached flattened rings per mark live in the geometry module, which is what `intersections` needs (perf 3).

## Phase 4: Evaluation cut-off and server (M)

Structural, but with little lag payoff on today's documents.

Detailed implementation plan: [phase-4-plan.md](phase-4-plan.md), tickets **29–35** (33 adds the Clock/Component profiling workloads both phases need).

- **Evaluator early cut-off (perf 8).** A node that re-evaluates to the same output stops dirtying its downstream. Matters most for Clock-driven chains, which the audit did not profile.
- **Document channel on the server (arch 5).** Closing headless pages and bounding the Log and undo stack in memory (perf 11) belong inside it.
- **Finish a Transaction (arch 6).** The Tie clean-up invariant. No perf link; do it when `core/edits.js` is next open.

## Phase 5: standalone easy wins (S each)

Detailed implementation plan: [phase-5-plan.md](phase-5-plan.md), tickets **14–21**. Start with the Outline rendering-lifetime fix and repeated-transition browser regressions, then scroll intent and safe allocation reductions. Raster budgets, copy caps and blur quality require explicit policy decisions before implementation; these are not all behaviour-preserving S-sized changes. Tie-token caching has already been absorbed by Phase 2.

None depend on the phases, so they can be slotted in at any time.

- Outline rows freezing (selection 1): hoist the two `For`s out of the `Show` in `app/outline.js:95`–`96` (fix already confirmed), and grep for the same trap elsewhere. A confirmed, user-visible bug: do not make it wait for Phases 1–4.
- Outline scrolls only when the selection changes (selection 2).
- Reuse the Frame's canvas instead of recreating it per draw (perf 7).
- Clamp the GL canvas size in `components/shader/shader-gl.js:63`–`68` (perf 4, the S part).
- Cache `tieTokens` instead of calling `getComputedStyle` each run.
- `lens-blur` tap count, caps on `repeat` and `kaleidoscope`, `duotone-dither`'s per-evaluation canvas, `tiny-stroke`'s `structuredClone`.

## Easy wins to skip, because a phase absorbs them

- Skipping `setResults` when nothing is dirty, and the release hitch: Phase 1.
- Splitting view memos, the per-node Edge scans, selection 3–7: Phase 2.
- `accordion` and `ribbon` texture cache keys, `union` running twice: Phase 3. If Phase 3 is months away, the texture cache fix is small enough to do twice now.

## The seven architecture candidates

| # | Candidate | Strength | Evidence |
|---|---|---|---|
| 1 | One edit gesture for node data | Strong | "Set or insert, preview live, commit on release" is hand-written five times. |
| 2 | A Board view model under the Board | Strong | `Board()` is one ~930-line closure in the most-changed file; no test imports it. |
| 3 | One box Handle; split `core/handles.js` | Strong | The same `move` scaffolding is in eight Handle definitions; the file mixes DOM-free maths with DOM mounting. |
| 4 | A paper scene behind ribbon and accordion | Worth exploring | Camera fit, lights, materials, texture painting, WebGL runtime and the orbit gesture are copied between the two. |
| 5 | A Document channel on the server | Worth exploring | The websocket dispatch is in `server/main.js`, which listens at import and cannot be loaded by a test. |
| 6 | One way to finish a Transaction | Worth exploring | Seven edit builders each append `emptiedTies` by hand. |
| 7 | One answer to "what feeds this input?" | Speculative | The Inspector and the Board each restate which Edge an input honours. |

No candidate contradicts an ADR.

## Comments
