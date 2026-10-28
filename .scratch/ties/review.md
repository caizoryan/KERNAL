# Review: ties branch

Reviewed: `ties` at `ecc302a` against `main` (merge-base `8b6811a`). Spec `.scratch/ties/spec.md`, tickets 01–08, ADR 0010. Both axes were reviewed (Standards, Spec) and the merge commits (03/04/05/08, then 06/07) were checked by hand. `node --test` passes (301).

The core edits combine correctly after the auto-merges:
- `emptiedTies` is used by `removeEdges`, `removeNodes`, `replaceNodes`, `addNodeOnEdges`, `mergeNodes` and `untieEdge`.
- Paste and duplicate remove nothing, so they don't need it. They remap ties correctly, and the inside/outside rule holds.
- `moveSelection` drops selected ties that `moveNodes` already carries, so nothing moves twice.
- Cluster label drags clear the selection first, so unrelated selected ties don't ride along.
- The gesture table lists all four new gestures.

The defects are in the ⌫ composition in `app/board.js`, which joins three edits that each clean up ties on their own and has no test.

Reproductions below were run as a script that copies `deleteSelection`'s composition (board.js:504-519) against the real `core/edits.js` and `core/operations.js`.

## High

### H1. ⌫ throws when a selected tie is also emptied by the deleted nodes or edges
`app/board.js:512-515` (with `core/edits.js:218`, `:321`, `:315`)

`deleteSelection` concatenates three operation lists:
- `removeNodes(...)`, whose `emptiedTies` may emit `remove ["ties", t]`;
- `removeEdges(...)`, which can emit the same remove;
- `removeTies(document, selectedTies())`, which emits `remove ["ties", t]` for every selected tie.

Only `removeTies`' edge operations are filtered (`stripped`). Its tie removals are not. So a tie that is both selected and emptied is removed twice, and the second remove throws `nothing at ties/t` (`core/operations.js:46`).

What the user sees:
- `channel.show()` swallows the error, so the document doesn't change.
- The server rejects the transaction, with only a `console.warn`.
- The selection is still cleared (`select([])` at :517). Nothing is deleted and no error is shown.

Failure scenarios (both reproduced):
- Edges e1 (a→b) and e2 (c→b) both pass through tie t. ⇧ drag a band over the bundle, which selects e1, e2 and t, then press ⌫. Result: `nothing at ties/t`, nothing deleted.
- Select nodes a and c, ⇧ click t's bar, press ⌫. Same error.

This is the common case: band select picks up a tie and its edges together.

### H2. ⌫ on nodes plus edges can leave a tie with no edges
`app/board.js:506-510`

`removeNodes(document(), nodes)` and `removeEdges(document(), selectedEdges()…)` each run `emptiedTies` against the original document, so neither sees the other's removals. A tie whose edges are split between the two sets survives with no edges. This breaks the spec ("a tie never outlives its last edge", Decision 7).

Failure scenario (reproduced): e1 (a→b) and e2 (c→b) pass through t. Select node a, ⇧ click edge e2, press ⌫. Both edges are gone, but `ties.t` stays in the Document. Nothing draws it (`tieLayout` gives it no members), so it can't be selected or deleted from the Board. It is invisible garbage, and it is copied, saved and shared.

Fix for H1 and H2 together:
- Move the composition into `core/edits.js` as one edit, e.g. `removeSelection(document, { nodes, edges, ties })`.
- Build it from the raw edge and node removals, the ties' edge-list rewrites for surviving edges, and `remove ties/<selected>`.
- Append a single `emptiedTies(document, ops)` over the combined operations, excluding ties already removed.
- Add tests to `test/edits.test.js`: band selection of edges plus tie; nodes plus tie; node plus edge splitting a tie. In each, assert that the transaction applies, no tie is left empty, and the undo inverse restores everything.

## Medium

### M1. Selection-composing logic lives in board.js, untested
`app/board.js:347-351` (move), `app/board.js:504-519` (delete)

Both handlers pick apart operation paths (`op.path[0] === "ties"`, `op.path[1]`) to combine core edits. The spec's Testing section asks for tests of "every edit listed above", including "selected ties move with the selection" and ⌫ "in the same Transaction". Neither path is covered, which is how H1 and H2 got through.

The move composition is currently correct. The scenario to protect: a tie that is both selected and self-contained must move by (dx, dy) exactly once. Move it into `core/edits.js` (e.g. `moveNodes(document, ids, dx, dy, { ties })`) and test that case. This is the Feature Envy the Standards axis flagged; it matters here because it hides real bugs.

### M2. `replaceNodes` and `mergeNodes` work around `removeNodes`' own tie cleanup
`core/edits.js:107`, `core/edits.js:172`

Both call `removeNodes(...)`, filter out its `"ties"` operations, and run `emptiedTies` again over the rebuilt list. That is correct today, but it is the same trap that caused H1: `removeNodes`' result now carries cleanup that is wrong once it is combined with anything else. Every future caller has to remember the filter.

Suggest an internal `nodeRemovals(document, ids)` that returns only edges, clusters and nodes. `removeNodes` would then add `emptiedTies` on top, and replace/merge/delete-selection would use the raw form. This is the same refactor as the H1/H2 fix, so do them together.

## Low

### L1. Tie insertion index is off when an edge's list holds a dangling tie id
`core/ties.js:62`, `:128` → `core/edits.js:285`

`crossedEdges` computes `crossings[edge]` as a stretch index over `tieLayout`'s routes, which drop ids missing from `document.ties` (`listOf`). `tieEdges` inserts at that index into the raw `edge.ties`, dangling ids included.

The spec allows dangling ids ("ignored when drawing (defensive; edits never produce one)"), and agents edit with ordinary operations. For example, an agent can `remove ["ties","t0"]` without stripping edges.

Scenario: e.ties = ["gone", "t1"]. ⌥ draw a line across e between its output and t1. The crossing index is 0, so the new tie is inserted at raw index 0 and lands before "gone", which is harmless. Now draw it between t1 and the input: the index is 1, the new tie lands between "gone" and t1, and the edge's order becomes new → t1 when it should be t1 → new. The chain twists.

Fix: map the stretch index back to a raw index in `tieEdges`, by counting live ids. An alternative is to have `crossedEdges` report the tie the crossing follows, rather than an index.

### L2. Paste keeps a tie id the clipboard doesn't carry
`core/edits.js:399` (`retie`: `renamed[tie] ?? tie`), `:378`

`copyNodes` leaves dangling ids out of `clipboard.ties`, but the copied edges keep them in their `ties` lists. On paste, `retie` falls back to the old id.

Scenario: when pasting into another Document that happens to have a tie with that id, the pasted edge joins an unrelated bundle. This contradicts ticket 08: "No pasted or duplicated edge points at a tie that wasn't meant for it".

Fix: in `pasteNodes`, drop ids not in `cloned.renamed`. In `duplicateNodes`, inside edges should likewise only keep ids that were cloned.

### L3. Duplicated token values; one fallback already wrong
`core/ties.js:52`, `app/board.js:170`, `:261-262`, `:275`, `:772`

- `PITCH = 6` restates `--tie-pitch`.
- Every `tokenNumber` call hardcodes a fallback.
- `tokenNumber("--tie-width", 3)` (:262) disagrees with `tokens.css` `--tie-width: 4`.

This conflicts with principle 9 ("tokens in one CSS file") and principle 6 (no duplicated logic). The effect is only visible if the token fails to load: the hit reach would then differ from the drawn bar.

Fix: read each token once, e.g. a small `tieTokens()` used by `layout`, `tieAt`, `tieOnEdge` and `TieView`. Drop the fallbacks or make them match the tokens.

### L4. Bar-end geometry is computed twice
`app/board.js:263` (`tieAt`) and `app/board.js:979-983` (`TieView.end`)

The two copies of the padded bar ends must stay in sync, or the hit test drifts from the drawing. Compute the padded ends once, either in `tieLayout` (as `bar` plus padding) or in a shared helper.

### L5. Gesture table: band select line not updated
`app/board.js:9`

"⇧ drag background — select a region" doesn't mention that ties are now selected too (spec: "⇧ drag (band select): also selects ties whose position is in the region"). The new lines at :13-16 are complete.

### L6. Spec and glossary disagree on "control point"
`app/board.js:288`, `GLOSSARY.md:135`, `.scratch/ties/spec.md:75`

The code follows the spec's hint text "add a control point", but the glossary lists "control point" under _Avoid_ for Tie. This needs a decision from the user, not a code fix: either change the hint (e.g. "tie 1 edge" / "add a bend") or drop the term from _Avoid_.

### L7. Small API and duplication nits (judgement calls)
- `app/board.js:304`: adding to an existing tie passes placeholder `x: 0, y: 0` to `tieEdges`, which ignores them.
- `core/edits.js:279`, `:287`: the name `existing ? "add to tie" : "tie edges"` is written twice.
- `core/edits.js:294-295` and `:311-313`: the "keep the rest of the list, or remove the list when empty" step appears twice. Extract it, e.g. `withoutTies(edgeId, edge, removing)`.
- `core/edits.js:281` and `:395`: the branch "insert under `ties/id`, or create `ties`" appears twice.
- `app/board.js:482`, `:490`, `:498`, `:638`: the empty selection literal `{ nodes: [], edges: [], ties: [] }` is repeated. Use `select([])` or a constant.
- `core/edits.js:353`: `emptiedTies` is exported, but nothing outside `edits.js` imports it.

## Summary

| Severity | Count |
|---|---|
| High | 2 (H1, H2: ⌫ composition) |
| Medium | 2 |
| Low | 7 |

## Resolution

All findings fixed in one pass.

- **H1, H2, M1 (delete):** new `removeSelection(document, { nodes, edges, ties })` in `core/edits.js`. It builds raw node and edge removals, rewrites the lists of surviving edges for selected ties, and runs one `emptiedTies` pass over the combined operations; each tie is removed once. `deleteSelection` in `board.js` now just calls it. Tests: edges + their tie, nodes + tie, node + edge splitting a tie, tie alone, node + its own edge; each asserts no empty tie and a one-step undo.
- **M1 (move):** `moveNodes(document, ids, dx, dy, { ties })` now carries self-contained ties and the selected ties no node carries, each once; `moveSelection` just calls it. Tests cover both cases and the ties-only name.
- **M2:** internal `nodeRemovals` returns only edge, cluster and node removals; `removeNodes` adds `emptiedTies`; `replaceNodes`, `mergeNodes` and `removeSelection` use the raw form, so the `"ties"` filter is gone.
- **L1:** `tieEdges` maps the stretch index to a raw index by counting live ties (`rawIndex`). Test with a dangling id.
- **L2:** `pasteNodes` and `duplicateNodes` (inside edges) keep only ties that were cloned (`retied`); others are dropped. Tests for both.
- **L3:** `tieTokens()` reads the three tie tokens in one place; the `--tie-width` fallback now matches `tokens.css` (4).
- **L4:** `paddedBar` in `core/ties.js` is the one source of padded bar ends for `tieAt` and `TieView`. Test added.
- **L5:** gesture table line for ⇧ drag now mentions ties.
- **L6 (decided: "add a bend"):** the one-edge ⌥ hint in `board.js`, the spec (Gestures, ⌥ drag) and ticket 02 now say "add a bend". "control point" stays in the glossary's _Avoid_ list for Tie.
- **L7:** dropped the placeholder `x: 0, y: 0`; `tieEdges` computes its name once; `withoutTies` and `insertTies` helpers replace the duplicated steps; `selectionOf` replaces the repeated empty-selection literal; `emptiedTies` is no longer exported.
