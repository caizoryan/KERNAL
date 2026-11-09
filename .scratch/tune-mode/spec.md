# Spec: Tune mode and the Outline

Status: ready-for-human (implemented, awaiting review)

Read first: `GLOSSARY.md` (Mode, Outline, Spotlight, Focus, Frame, Inspector, View state, Variable, Function, Muted edge, Reference), `docs/adr/0002-view-state-on-server-per-viewer.md`, `.scratch/view-modes/spec.md`.

## Problem Statement

A Frame's picture is made by a graph of many nodes spread across the Board. To change a parameter I have to find the right node among the edges, select it, and edit it in the Inspector, then hunt for the next one. Editing every circle at once means ⇧-clicking each on the Board. There is no organised way to see "everything that makes this Frame" and work through its parameters.

## Solution

1. **Tune mode (T).** A third Mode beside normal (S) and view (V). Only Frames and pinned nodes show, at their saved places; edges, ties and Clusters are hidden. The view level and Focus are set aside while it is on and apply again, unchanged, when it is left. Esc returns to normal mode and keeps the selection. Entering it opens the Inspector.
2. **The Spotlight is the working Frame.** Clicking a Frame in tune mode makes it the Spotlight and selects it. The Spotlight's picture is not drawn behind the Board in tune mode; it is drawn as today in the other modes, so leaving tune mode with a Spotlight set shows it.
3. **The Outline.** A scrollable panel on the left, shown only in tune mode, with a row for every node that feeds the Spotlight Frame, the Frame included. "Feeds" is what evaluation reads: upstream along edges and References, through Variables to their writer, and into the bodies of called Functions; never through a muted edge or a broken Reference.
4. **Groups and order.** Two dropdowns head the Outline. *Group by*: Component (default) or steps from the Frame. *Sort by*: tunable fields (default), name, or nearness to the Frame. Groups fold.
5. **Selecting.** Clicking a row selects its node, and the Inspector shows it. ⇧-click toggles a row in the selection. Clicking a group's name selects every node in the group (⇧ adds them); its chevron folds it.
6. **Displays.** A node whose Component has a Display (a slider, a keyframe editor, a preview) shows it under its row, live and editable, as on the Board. The Frame's own Display is left out: tune mode shows it on the Board. *(Added 2026-11-09 after the first implementation.)*

## User Stories

1. As a designer, I want to press T and see only my Frames, so that I can pick the one I want to tune without the graph in the way.
2. As a designer, I want a mode button beside the normal and view buttons, so that I can enter tune mode without the keyboard.
3. As a designer, I want clicking a Frame in tune mode to make it the working Frame, so that the Outline lists what makes its picture.
4. As a designer, I want the Frame I am working on marked on the Board, so that I can tell which Frame the Outline belongs to.
5. As a designer, I want the Outline to list every node feeding the Frame, so that nothing that shapes the picture is missing.
6. As a designer, I want nodes reached through a Variable listed, so that a value I set far away and read by name is still tunable here.
7. As a designer, I want nodes inside a Function the Frame's graph calls listed, so that I can tune the Function's body.
8. As a designer, I want nodes behind a muted edge left out, so that the Outline shows only what the picture is made of now.
9. As a designer, I want nodes that feed other Frames but not this one left out, so that the Outline is about this Frame only.
10. As a designer, I want the Frame itself listed, so that I can change its size and renderer from the same place.
11. As a designer, I want rows grouped by Component, so that all my circles, texts and ribbons sit together.
12. As a designer, I want to group by steps from the Frame instead, so that I can read the graph as layers.
13. As a designer, I want to fold a group, so that Components I am not tuning stay out of the way.
14. As a designer, I want folded groups to stay folded when I switch Frames or reload, so that I don't refold them each time.
15. As a designer, I want to sort by tunable fields, so that nodes with nothing to tune sink to the end.
16. As a designer, I want to sort by name, so that I can find a node I know by name.
17. As a designer, I want to sort by nearness to the Frame, so that the nodes closest to the picture come first.
18. As a designer, I want my group and sort choices remembered, so that the Outline opens the way I left it.
19. As a designer, I want clicking a row to select the node and show it in the Inspector, so that I can edit its fields at once.
20. As a designer, I want ⇧-click to add or remove a row from the selection, so that I can edit several nodes together through the Inspector's shared rows.
21. As a designer, I want clicking a group's name to select every node in it, so that I can change, say, every circle's colour in one edit.
22. As a designer, I want selected rows highlighted, so that I can see what the Inspector is showing.
23. As a designer, I want clicking a node's marks in an editable Frame to still select that node, and its Outline row to highlight and scroll into view, so that I can go from the picture to the parameter.
24. As a designer, I want a row to show the node's name and its Component's icon, so that I can recognise it.
25. As a designer, I want the Outline to scroll on its own, so that a long list never moves the Board.
26. As a designer, I want the Outline to say "Click a Frame to see what feeds it" when no Frame is spotlit, so that I know what to do.
27. As a designer, I want the Outline to update as I wire, unwire, mute, add or delete nodes, so that it is always the current graph.
28. As a designer, I want a renamed node's row to follow the rename and stay selected, so that renaming from the Inspector doesn't lose my place.
29. As a designer, I want the view level and Focus I had to come back when I leave tune mode, so that tune mode never disturbs how I look at the Board.
30. As a designer, I want Esc to take me back to normal mode with my selection kept, so that I can carry on editing what I was tuning.
31. As a designer, I want pinned nodes to stay on screen in tune mode, so that a slider or fold editor I pinned is still usable.
32. As a designer, I want the Frame I tuned to be the Spotlight when I leave, so that there is one "Frame I am working on" everywhere.
33. As a designer, I want ⇧F to keep working in tune mode, so that the keyboard can set or stop the working Frame.
34. As a designer, I want ⌫ to delete the selected nodes even when they show only as Outline rows, so that selection means the same thing in every mode.
35. As a designer, I want undo and redo to work in tune mode, so that tuning is as safe as editing.
36. As an agent, I want a viewer's mode, Spotlight and Outline settings in their View state, so that I can see what the user is tuning and screenshots can reproduce it.

## Implementation Decisions

- **Mode.** View state's `mode` gains `"tune"`. T sets it, the mode switch gets a third button, Esc leaves it as it leaves view mode. Nudge stays normal-mode only; arrows do nothing in tune mode.
- **What shows.** In tune mode the Board shows a node only if it is a Frame or pinned, regardless of `level` and `focus`, which are neither read nor written while the mode is on. Frames show as they do at the "frames only" view level (titles and ports hidden is not required; reuse that level's look). Hidden nodes keep to the existing rule: band select, ⌘A and copy skip them.
- **Spotlight.** No new state: the Outline reads the existing `spotlight`. In tune mode a click on a Frame sets it (never toggles it off) and selects the Frame; a click on a mark inside an editable Frame sets it and selects the mark's node, as Frames do today. The backdrop picture is not rendered while `mode` is tune. The spotlit Frame carries a visible mark on the Board in tune mode. ⇧F and the command bar actions are unchanged.
- **Outline model, a new DOM-free core module** beside Focus and the Inspector's model. One function takes the Document, the components and the Spotlight Frame's id plus `{ groupBy, sortBy }`, and returns the groups in order: each `{ key, label, nodes }` with nodes as `{ id, component, steps, fields }`.
  - *Feeds* is a walk upstream from the Frame over the same edges evaluation orders by (the evaluator's internal edge list, which already turns Variables into writer edges, adds Function bodies as dependencies of their calls, and drops muted edges and broken References). That list is exported from the evaluator rather than re-derived, so the Outline cannot drift from evaluation.
  - `steps` is the fewest such edges from the node to the Frame; the Frame is 0. A Variable hop or a Function-body dependency counts as one step.
  - `fields` is the number of visible (not `hidden`) fields in the node's Component's Schema, wired or not, so rows don't move as edges are drawn.
  - *Group by* `component`: one group per Component, labelled with its id. `steps`: one group per distance.
  - *Sort by* orders rows within a group, and groups by their first row under the same sort: `fields` (most first), `name` (A–Z by node id), `steps` (fewest first). Ties break by name, so the order is total and stable.
- **Outline settings** live in View state per viewer (ADR 0002), as `outline: { groupBy, sortBy, folded }`, `folded` being the keys of folded groups. This differs on purpose from the Inspector's folded groups, which are kept per browser. Defaults: `component`, `fields`, nothing folded.
- **Outline panel, a new app module** beside the Inspector. Fixed at the left, scrollable, stops pointer and wheel events reaching the Board as the Inspector does, and is mounted only in tune mode. The component Palette's toggle sits in the same corner; in tune mode the Outline takes that place and the Palette is not shown.
- **Selection** goes through the Board's existing node selection, so the Inspector, Handles in Frames and ⌫ behave as they already do. A newly selected row that is out of sight scrolls into view.
- **Renames.** View state already follows renames for selection and Spotlight; `outline.folded` holds group keys (Component ids, step numbers), never node ids, so it needs nothing.
- Update the Board's key map comment, `docs/` where modes are described, and the headless client's view restore if it lists known view fields.

## Testing Decisions

Good tests here check what a viewer would see for a given Document, never how the walk is done.

- **Outline model (node `--test`)**, in the style of the Focus and Inspector model tests: built from small literal Documents and stub components.
  - Lists the Frame and everything upstream; leaves out downstream nodes and nodes feeding only another Frame.
  - Follows a Reference; follows a Variable from reader to writer and on upstream; includes a called Function's body; skips a muted edge and a broken Reference.
  - `steps` is the shortest distance when a node is reachable two ways.
  - Each group-by and sort-by combination gives the expected groups and order; field-less nodes come last under `fields`; ties are stable.
  - No Spotlight, or a Spotlight that is not a Frame, gives no groups.
- **View state**: the existing view-state tests gain a case that `outline` settings survive a rename untouched.
- **Browser**: one check in the style of `npm run test:browser`, or a manual run, that T hides non-Frames, clicking a Frame fills the Outline, clicking a row shows it in the Inspector, ⇧-click adds a second, and Esc restores the earlier view level and Focus.

The single seam is the Outline model's one function; the panel is a thin reading of its result.

## Out of Scope

- Showing a node's Controls inside the Outline; the Inspector stays where fields are edited.
- Grouping by Cluster, a flat ungrouped list, and sorting by order added.
- Searching or filtering the Outline.
- Keyboard navigation between rows.
- Renaming, reordering, muting or deleting from the Outline's rows themselves.
- Changing Focus to count Variables and Functions as the Outline does.
- Laying Frames out in a grid in tune mode.

## Further Notes

- Focus "linked" follows only drawn edges and References, both ways; the Outline follows what evaluation reads, upstream only. The two now disagree about a Variable hop. Left as is; worth revisiting if it confuses.
- No ADR: none of these decisions is hard to reverse.
- Decided in a grilling session on 2026-11-09. Defaults the user has not explicitly confirmed: default sort `fields`; a Frame click also selects it and never un-spotlights; entering tune mode opens the Inspector; ⌫ acts on Outline-only selections; the Palette is not shown in tune mode.
