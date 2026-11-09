# Selection bugs: findings

Scope: app/outline.js, app/board.js, app/inspector.js, core/outline.js, channel/view-state. Nothing in the repo was modified.
Reproduced with Playwright against a copy of `documents/` on private ports (servers stopped). Scripts and screenshots are in this directory.
Test doc: `wg-intersect-marks` (tune mode: `T`, zoom out with Ctrl+-, hide Inspector with `I` so it does not cover Frames), plus `wilson-first` for normal-mode checks.

Selection model: one source of truth, `view().selection = { nodes, edges, ties }` (board.js:77-87), persisted per viewer by the server. The board highlight, the Outline highlight and the Inspector all read `selectedNodes()`, so the three agreeing is only broken when a surface is stale itself (bug 1) or when something other than selection state moves.

---

## 1. Outline rows freeze / go stale when the group set changes (Spotlight change, Group-by change)  [CONFIRMED, severity HIGH, this is the "buggy outline panel" report]

Repro A (Spotlight):
1. Open `wg-intersect-marks`, press `T`, zoom out, press `I`.
2. Press on the body of Frame `m-family` (Outline shows path 3, rect 1, frame 1, intersections 3).
3. Press on the body of Frame `m-nest` (it has no `intersections` group).
4. The title says "Outline of m-nest", but the rows are still `m-family-a, m-family-b, m-family-c, m-family-bg, m-family`. Board selection is `m-nest`, the highlighted Outline row is `m-family`. Clicking those rows selects nodes that do not feed m-nest. Every later Spotlight change leaves the rows frozen (t15.mjs: third-dark to nest to family to house-heart are all stuck on third-dark's rows).
   Screenshot: t10.png.

Repro B (Group by):
1. Spotlight `m-family`; set "group by" to "steps" (renders OK), then back to "component".
2. Group headers show no label and count 0, icons are "?", rows are mixed up (bug-regroup-2-back-to-component.png, t20.mjs).

Root cause: app/outline.js:94-97 and app/outline.js:98-100. Both are `h(Show, {...}, () => h(For, ...))` with a zero-arity child function. In the vendored hyperscript (vendor/solid/h.js), `h(...)` returns a one-shot thunk; the `For` (`h(For, { each: keys })`, and the per-group `h("ul", h(For, { each: ids }))`) is actually created inside the tracked render effect that `insert()` makes, and that effect also reads the For's own output memo. When the number of sections (or rows) changes, the For's output array changes, the effect re-runs, its cleanup disposes the For and all its sections, and the thunk returns the cached DOM instead of rebuilding. Result: dead, stale DOM. Instrumented copy log: `SECTION DISPOSED path/rect/frame` right after `KEYS path,rect,frame`, with no `SECTION` re-creation.
Verified fix: in a scratch copy, building the two `For`s once outside the Show child (`const LIST = h(For, ...)()` and `const UL = h("ul", h(For, ...))()`, with Show returning the prebuilt value) made both repros pass. See outline.hoisted.js (first level only) and repo-copy/app/outline.js (both levels) in this directory.
Fix direction: create the For lists outside tracked effects (hoist them, or use `Show` children with arity 1, or do not wrap them in a function child at all).

## 2. Outline scrolls back to the selected row on every unrelated view change  [CONFIRMED, severity MEDIUM]

Repro: viewport 1600x560, spotlight `m-family`, click the last row `m-family-triple`, scroll the Outline to the top by hand, then pan the board with the wheel, or drag the Outline's resize grip, or fold/unfold a group, or change a dropdown. The Outline snaps back to the selected row (scrollTop 0 to about 443; t21.mjs).
Root cause: app/outline.js:79-83. The effect reads `selection()`, which is `selectedNodes()` (board.js:84): a freshly filtered array derived from `current()`, which is `{...BLANK_VIEW, ...view()}`. Any `setView` (pan, zoom, width, fold, per-node Display state) re-runs the effect and calls `scrollIntoView` again. Also `groups()` is read as a dependency.
Fix direction: derive a primitive memo (`last = createMemo(() => selection().at(-1))`) and scroll only when that id changes. Also consider not scrolling for rows the user just clicked.

## 3. Plain click on an already-selected node in a multi-selection does not narrow the selection  [CONFIRMED, severity MEDIUM]

Repro (normal mode, `wilson-first`): click node title A, shift-click B, click A again without dragging. Selection stays [A, B] (t22.mjs). This also bites after "select group in the Outline then click one node on the Board".
Root cause: board.js:524-533 (`onTitleDown`): `ids = selectedNodes().includes(id) ? selectedNodes() : [id]` is meant for dragging the whole selection, and nothing collapses to `[id]` on release when the press did not move.
Fix direction: remember the press; on pointerup without movement (like the background `moved` test at board.js:309-317) select `[id]`.

## 4. Shift-click on empty Board clears the selection  [CONFIRMED, severity LOW]

Repro: select any node, shift-click empty background (no drag). Selection becomes empty (t22.mjs).
Root cause: board.js:316 `if (!moved) return select([])` ignores `event.shiftKey`, though shift is the modifier for additive/band selection. Shift-drag band selection also replaces rather than extends the selection (board.js:333-348).
Fix direction: skip the clear for shift presses; union the band with the existing selection.

## 5. Selection of a remotely deleted node comes back after undo  [CONFIRMED, severity LOW]

Repro (two tabs on one document): both select node N; tab 2 presses Backspace and then Ctrl+Z. Tab 1's highlight disappears on delete and silently reappears on undo (t23.mjs).
Root cause: `selectedNodes()` filters ids lazily at read time (board.js:84-86) and never prunes the stored `view.selection`, so stale ids stay in view state (and the server copy) and become live again when the id reappears. The same applies to `selectedEdges`/`selectedTies`. Rename is handled correctly (core/view-state.js `renameInView`, server/view-states.js).
Fix direction: prune stale ids from the stored selection when the Document changes (or accept and document it).

## 6. Delete / group / ungroup act on selected nodes that are not visible in tune mode  [SUSPECTED, severity LOW to MEDIUM; Backspace part observed]

Outline picks non-Frame nodes while tune mode shows only Frames (board.js:204 `shown`). Backspace then deletes them (observed in t2.mjs: row `m-family-bg` selected, Backspace removed it from the Document and the Outline row vanished), while Copy filters by `shown` (board.js:788, `onCopy`) and Select-all filters by `shown` (board.js:771). Backspace, group (board.js:773) and ungroup (board.js:772) do not filter, so the action surface differs per command and the user cannot see what a keystroke will hit. A focused Outline row button is not covered by `typing()` (board.js:603: only input/textarea/select/contenteditable), so Backspace/Delete there deletes the selection.
Fix direction: decide one rule (act on `selectedNodes()` regardless, or on shown only) and apply it to all shortcuts; consider a confirm or a visible count when the selection includes off-Board nodes.

## 7. Minor / suspected

- Outline Shift-click only; Cmd/Ctrl-click on a row behaves as a plain click (app/outline.js:36 `pick` checks `shiftKey` only), though the Board uses Cmd for pass-through only, so it is not a conflict, just inconsistent with common expectation. SUSPECTED, LOW.
- Outline `select()` always replaces edges/ties with `[]` (board.js:268, `select: (nodes) => select(nodes)`; board.js:987). Selecting an Outline row drops a selected edge or tie. SUSPECTED, LOW.
- Selection that came from the Outline keeps pointing at nodes not in the Outline after the Spotlight moves, if the press on the new Frame does not select (board.js:228 `onTuneClick` selects the Frame only when the selection is empty; in the Frame display path the Frame did get selected in all my runs, so this was not reproduced). SUSPECTED, LOW.
- `Escape` in tune mode only leaves the mode (board.js:764-770 order); a second Escape clears. By design per header comment (board.js:31).

---

## Structural causes

1. Reactive-structure bug in the new component (bug 1) is the dominant defect: the Outline's two nested `Show`+`For` function-children trap the lists in a tracked effect. This is easy to reintroduce anywhere else the code uses `h(Show, props, () => h(For, ...))`; grep for the pattern (board.js, inspector.js also use `h(Show ... () =>` and `h(For`) and check each one that can change its row count. Worth a lint or a small helper (`list(each, fn)` that builds the For in the component body).
2. Selection state is a single source of truth (`view.selection`), which is good, but it is read through functions that allocate a new array on every call (`selectedNodes()`), so every consumer re-runs on any view change (pan/zoom/panel). That is the cause of bug 2 and of the Inspector `entries` memo recomputing on every pan. Expose memoised accessors (`selectedNodes` as `createMemo` with array equality, like the `same` equality in app/outline.js:21) and use them everywhere.
3. Selection is validated at read time only (`selectedNodes()` filter) rather than maintained when the Document changes (bugs 5, 6).
4. Click semantics for selection are scattered across pointerdown handlers (title, edge, tie, background, Frame marks via `editor.select`, Outline), each with its own idea of shift/replace/toggle (bugs 3, 4, 7). A single `applySelection(event, ids)` helper would unify them.

## Files in this directory

- t2 to t23 `.mjs`: repro scripts (`lib.mjs`, `lib2.mjs` helpers)
- t10.png, bug-regroup-1-steps.png, bug-regroup-2-back-to-component.png, bug-scrolljump.png: screenshots
- repo-copy/: scratch copy of the app with the verified bug-1 fix (not the repo)
