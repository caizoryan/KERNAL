# Overhaul Phase 1: manual acceptance checks

These checks are **not yet signed off**. Automated tests and profiling do not establish visual/gesture correctness. Phase 1 was committed on `woodgreen` as `02ccdbd`. Test the current working tree; no additional commit is needed to run it.

## Safe setup

Run against disposable copies, not your working Documents:

```sh
QA=$(mktemp -d /tmp/lp-overhaul-qa.XXXXXX)
cp -R documents/wg-chain documents/wg-third-doorway documents/wilson-prism-glass-blend "$QA/"
DOCUMENTS_DIR="$QA" PORT=4300 npm start
```

Open `http://localhost:4300/d/wg-chain` and then `http://localhost:4300/d/wg-third-doorway`. Keep the browser console open. Pause the Clock so animated content does not obscure changes. Use `S` for normal mode, `V` for view mode, `T` for tune mode, `I` for the Inspector. Move keyboard focus out of inputs before Board shortcuts or undo.

For each gesture below, record the starting value/position. On release, expect one new transaction in Activity, **one ⌘Z** restores the entire gesture and **one ⇧⌘Z** reapplies it. There should be no console exceptions, flickering/remounted controls, disappearing wires or stuck preview.

## 04: optimistic channel — two independent viewers

Use a second browser window/profile (or an incognito window) and type the same URL into its address bar. Avoid Duplicate Tab: that can copy `sessionStorage` and its viewer identity. If necessary, run `sessionStorage.removeItem("viewer"); location.reload()` in the second window's console before testing.

- [ ] Drag a node in A. A previews smoothly; B sees the final position on release. Undo/redo in A propagates to B.
- [ ] Edit a different node in B. A receives it. Undo in B undoes B's edit, not A's; undo in A targets A's own history.
- [ ] While A holds a live number scrub, commit an edit to a different node in B. Release A. Both edits survive and both windows converge; neither preview sticks.
- [ ] Rename a selected node in A. Its wires, selection and Inspector follow the new id in both viewers. Undo the rename from A and check again.
- [ ] Reload both windows. Confirm the committed Document is the same, while each viewer keeps its own pan/zoom/selection.

## 05: one edit gesture — one undo step per gesture

Use `wg-chain` first; repeat representative checks on `wg-third-doorway`.

- [ ] **Control scrub:** scrub a numeric control on a node Display. Watch the output change live. Release, then undo/redo once.
- [ ] **Display drag:** drag a component's own editable Display control. Confirm its final value and one undo step.
- [ ] **Frame Handle:** select a mark-producing node whose Handle appears in a Frame. Drag the Handle, then undo/redo once. Check both the rendered mark and its data.
- [ ] **Group move:** select two movable mark nodes and drag a Handle that moves them together. All participants preview and finish together; one undo restores all of them.
- [ ] **Nudge run:** select those mark nodes and press an arrow several times quickly. Wait for the run to finish, then undo once. Repeat with ⇧ (ten-unit steps), and with a selection/mode change ending the run.
- [ ] **Inspector multi-edit:** select several nodes that share an editable row/value. Scrub that Inspector row. Only the matching participants change; one undo restores all participants.
- [ ] **No-op:** scrub/drag away and back to the exact starting value. Release. There should be no extra undo step or stale preview.

## 06: per-id Board readers — visible behaviour unchanged

Do this on both `wg-chain` and `wg-third-doorway`:

- [ ] Drag a node by its title. Only it and attached wires move. Its Display, port labels, reference markers and Inspector remain present and correct; undo/redo restores position.
- [ ] Plain-click and ⇧-click nodes, Edges and Ties. Selection highlights and Inspector content agree. Click an Inspector source chip to reveal its node.
- [ ] Add, delete and undo a node and an Edge. The lists update immediately; restored entities render correctly. Rename a node and verify its wires and selection follow it.
- [ ] Pin a node with its title's pin button. Pan/zoom: it stays fixed to the screen, with wires meeting its ports. Unpin it.
- [ ] In view mode (`V`), use ←/→ through view levels and ↑/↓ through Focus. Check hidden nodes/ports, the Frames grid, and restoration on return to normal mode (`S`).
- [ ] Select a Frame and press ⇧F. Check Spotlight, its lock/unlock and editable Handles. Toggle it off; delete/undo the Frame and confirm no stale Spotlight remains.
- [ ] Enter tune mode (`T`), click a Frame and inspect its Outline. Pick a row, edit its Inspector value and any embedded Display. Change grouping/sort, then return to normal mode. Report frozen Outline rows separately: this was a known pre-Phase-1 issue, not fixed here.
- [ ] Group/ungroup nodes (⌘G / ⌘⇧G). Move a Cluster by its label; check its box and members. Exercise existing Ties: select/move, ⌥-draw a Tie, ⌥-click to untie, undo/redo.
- [ ] Exercise a function-call node: change its function-entry argument names and check the call's port labels and wire endpoints refresh. Delete/restore the declaration and check for console errors.

## Report back

For a failure: Document, node ids, exact steps, expected/actual result, console error, and whether a reload fixes it. Record pass/fail next to the boxes above. Only then tick the manual acceptance boxes in tickets 04, 05 and 06.

## Phase 2: human acceptance still open

The implementation and automated evidence are summarized in [after-phase-2.md](after-phase-2.md). `npm test` passes 608 tests; `npm run test:board` passes real Chrome/two-tab integration checks on disposable Documents. These are automated checks, **not human visual sign-off**. Keep the following boxes open until someone performs them using the safe setup above:

- [ ] Click versus drag an already-selected title in a multi-selection, including pinned titles; inspect selection highlights and movement. Check plain/Shift picks on nodes, Edges and Ties.
- [ ] Shift-click empty space and Shift-drag a region; verify retained/additive selection visually. In tune mode, check Outline row/group Shift/Command toggling and embedded Displays. In a Frame with wired Handles, check Shift picks retain Edges/Ties and Handle gestures still feel correct.
- [ ] In tune mode, copy/delete/group/duplicate an Outline-selected non-Frame; outside tune, verify Focus/view-level-hidden nodes are not affected. Check pin, pass-through and nudge use the same actionable participants.
- [ ] With two independently identified viewers, select a node, Edge and Tie in A; delete in B and undo in B. Confirm A never reselects removed ids. Check rename and local delete/undo separately.
- [ ] Inspect Tie slots, order and chains while moving an endpoint and a Tie. Exercise Alt-draw/add-to-Tie/untie and undo/redo. Inspect pinned wire endpoints during pan/zoom and refresh a stylesheet/theme to check token changes.
- [ ] Copy/paste after panning and three repeated pastes; inspect placement. Check nudge quiet timeout and selection/mode-change completion, including Shift steps. Inspect Spotlight scaling, lock/Handles, rename and permanent exit when its Frame changes Component.

Record the Document/ids, steps and pass/fail before checking the manual boxes in tickets 09, 11, 12 and 13. Independent code review is also still required. Remaining measured limitations include the large-Document pan tail and local-release sample; see the Phase 2 summary rather than assuming all editing cost is constant.
