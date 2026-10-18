# Spec: Handles, the Inspector, and Displays

Status: ready-for-agent

Read first: `GLOSSARY.md` (especially Control, Display, Handle, Inspector, Frame, View state), `docs/adr/0008-handles-are-closures-sent-over-edges.md`, and ADRs 0001–0007. This spec uses the glossary's vocabulary throughout.

## Problem Statement

Editing a node means editing fields drawn on the node itself. Every node on the Board carries its full set of Controls, which makes nodes large and noisy and gives no way to edit several nodes at once. Nothing graphic can be edited where it appears: to move a circle you type numbers into its node, not drag the circle in the Frame that shows it. Components also have no way to package their own on-Board interactions (a bounding box, orbit controls for a 3D component). And a node gives no quick sense of what it draws: a text node doesn't show its typeface or colours.

## Solution

Three changes, using the glossary's terms:

1. **Handles.** A component can output a Handle: a closure that, once mounted, builds its own UI and pointer handling and edits its node's data. A Handle travels over an Edge, like marks. A Frame with Handles wired in becomes editable: clicking a node's marks in the Frame selects that node and activates its Handle (e.g. a circle's bounding box, dragged to move it or resized to change its radius). Handles are never part of what a Frame outputs or exports.
2. **The Inspector.** Schema-generated Controls leave the node and move into a hideable panel beside the Board, the Inspector, which shows the Controls for the selected nodes. With several nodes selected, each field (matched on name plus kind) appears once, with one row per distinct value. Editing a row changes every node holding that value, as one Transaction. Fields fed by an edge are shown read-only with the value they receive.
3. **Displays.** A component can export a Display: UI shown on its node's body. Interaction-heavy UI that belongs on the node becomes a Display (the slider, slider2D's pad, fold's fold-line editor, ghost's paper editor, and the Frame's picture, which is already one). Text, rect, circle and line get small preview Displays that show their look (typeface as "Aa", fill and stroke colours) at a fixed size, using the values the node receives (edge-fed values where wired, node data otherwise).

## User Stories

1. As a designer, I want to wire a circle's Handle output into a Frame, so that I can edit that circle directly in the Frame.
2. As a designer, I want to click a circle's marks in an editable Frame and have that circle become selected, so that I can start editing it where I see it.
3. As a designer, I want the selected circle's bounding box to appear over its marks in the Frame, so that I can see what I'm about to drag.
4. As a designer, I want to drag a circle's bounding box to move the circle, so that I can position it visually.
5. As a designer, I want to drag a corner or edge of a circle's bounding box to change its radius, so that I can size it visually.
6. As a designer, I want a Handle drag to show live while I drag and count as one undo step when I release, so that dragging feels direct and undo stays predictable.
7. As a designer, I want a Handle to leave alone any field fed by an edge (a circle with a wired `x` only drags vertically), so that I never edit data that has no visible effect.
8. As a designer, I want clicking an empty part of an editable Frame to clear the selection, so that it behaves like the Board.
9. As a designer, I want selection in a Frame and on the Board to be the same selection, so that the Inspector, the Board and the Frame always agree.
10. As a designer, I want several circles wired into one Frame, each selectable and draggable, so that I can compose a layout in one place.
11. As a designer, I want overlapping marks to select the topmost node's marks when clicked, so that clicks are predictable.
12. As a designer, I want a Frame without any Handles wired in to behave exactly as it does today, so that existing Documents are unaffected.
13. As a designer, I want exports and the Frame's marks output to contain only marks, never Handles, so that editing UI never ends up in my artwork.
14. As a component author, I want to return a Handle from my Transform as a closure that receives an `edit` function and frame-coordinate helpers, so that I can build any interaction (e.g. orbit on ⇧ drag for a 3D component) without the environment knowing about it.
15. As a component author, I want my Handle to be told which of its node's fields are wired, so that it can lock those.
16. As a component author, I want my Handle to know the Frame's zoom and the Board's zoom, so that it can convert pointer movement into points.
17. As a component author, I want to declare a hit area for my Handle's node, so that a Frame can tell when its marks are clicked.
18. As a designer, I want a hideable Inspector panel beside the Board, so that I can edit the selected nodes without the Controls cluttering the nodes.
19. As a designer, I want the Inspector's open or closed state remembered as part of my View state, so that it stays how I left it.
20. As a designer, I want a keyboard shortcut to show and hide the Inspector, so that I can toggle it quickly.
21. As a designer, I want the Inspector to show every field of a single selected node, so that I can edit any of its node data.
22. As a designer, I want to select a circle and a rect with different fills and see `fill` once with two value rows under it, so that I can see the difference at a glance.
23. As a designer, I want to select two circles with the same fill and a rect with a different fill and see two rows, one linked to both circles, so that identical values are grouped.
24. As a designer, I want editing a value row to change every node holding that value, as one undo step, so that I can restyle many nodes at once.
25. As a designer, I want fields only some selected nodes have (a circle's `radius`) to still appear, linked to just those nodes, so that nothing is hidden by multi-select.
26. As a designer, I want two fields to group only when both name and kind match, so that unrelated fields with the same name stay apart.
27. As a designer, I want a field fed by an edge shown read-only with the value it's receiving and a mark showing it's wired, so that I understand why I can't change it.
28. As a designer, I want a field wired on some selected nodes and unwired on others to show its wired rows read-only and its unwired rows editable, so that I can still edit the nodes that will respond.
29. As a designer, I want the Inspector to show nothing (or a short hint) when no nodes are selected, so that it's clear what it's for.
30. As a designer, I want hidden schema fields (like ghost's `residue`) kept out of the Inspector, so that internal data isn't exposed.
31. As a designer, I want structured fields (arrays, objects) editable in the Inspector as today, so that nothing loses its editor.
32. As a designer, I want a slider node to keep its slider on the node, so that I can drag it without selecting it first.
33. As a designer, I want slider2D's point pad on its node, so that I can drag the point directly.
34. As a designer, I want fold's fold-line editor on its node, so that I can shape folds where I see them.
35. As a designer, I want ghost's paper editor on its node, with its paragraph dragging and residue words unchanged, so that ghost still works as before.
36. As a designer, I want a Frame's picture and export buttons on its node as today, so that Frames are unchanged.
37. As a designer, I want a text node to show "Aa" in its typeface with its fill colour, so that I can tell text nodes apart at a glance.
38. As a designer, I want rect, circle and line nodes to show their shape with their fill and stroke at a fixed size, so that previews stay consistent regardless of the mark's real size.
39. As a designer, I want a preview to show the colour a node receives over an edge, falling back to its node data, so that the preview matches what the node draws.
40. As a designer, I want previews to update when a received value changes (including from the Clock), so that they stay accurate.
41. As a designer, I want nodes without a Display to show just their title and ports, so that the Board stays compact.
42. As an agent, I want each node's resolved inputs and wired fields in its evaluation results, so that I can reason about what a node actually receives.
43. As an agent, I want the Inspector's open state visible in a viewer's View state, so that I can tell what a viewer is looking at.
44. As a designer, I want undo after an Inspector or Handle edit to revert exactly that edit, so that undo stays one gesture at a time.

## Implementation Decisions

- **Handle output kind.** A new output kind, `handle`. A component's Transform returns a Handle as a closure. Transforms stay pure: the closure is a value and does nothing until mounted. A Handle carries enough to be hit-tested (its node's hit area, in the Frame's points) and a mount function.
- **Handle mount interface.** The Frame mounts the active Handle with: `edit(fields, live)` for its own node (the same live/final convention as Controls and `editFields`: live edits are previewed, a final edit is one Transaction), the node's current data, the set of wired fields, and coordinate helpers that convert between client pixels and the Frame's points (accounting for Board zoom). The Handle returns UI that the Frame places over its marks and removes on unmount.
- **Handle identity.** A Frame must know which node each Handle came from, to link it to the selection. The edge a Handle arrives on gives the source node; evaluation passes Frame-side packets that keep this.
- **Frame becomes editable.** Frame gains a collected `handle` input. No separate EditorFrame component. A Frame's `marks` output and its exports include marks only; Handles are kept apart in its result.
- **Selection in a Frame.** Clicking inside an editable Frame hit-tests the Handles' hit areas, topmost first (edge order), and selects that node in the viewer's View state; ⇧ click toggles, as on the Board. Clicking empty Frame space clears the selection. Only selected nodes' Handles are mounted.
- **Circle, rect and line get Handles.** Circle: a bounding box that moves `x`/`y` and resizes `radius`. Rect: moves `x`/`y` and resizes `width`/`height`. Line: drags each endpoint. Each respects wired fields.
- **Evaluation results carry resolved inputs and the wired set.** Each node's result gains its resolved inputs (what the Transform received) and which input slots are fed by edges or variables. These are derived, never part of the Document.
- **Inspector model (DOM-free).** A pure function from Document, components, selection and evaluation results to Inspector entries. One entry per field matched on name plus kind across the selection, in first-seen schema order. Each entry has rows of `{ value, nodes, wired }`: nodes with equal values (deep equality) share a row, and wired and unwired nodes never share a row. The editor (range, step, options) comes from the first node's field declaration. Hidden fields are excluded.
- **Inspector edit.** A new DOM-free edit sets one field to one value on a list of nodes as one Transaction (insert or set per node, as `editFields` does today), named after the field.
- **Inspector panel.** A hideable panel beside the Board. Its open state is in View state under `panels` (alongside `palette`). It renders entries with the existing Controls by kind. Live edits preview across all a row's nodes; the final edit is one Transaction.
- **Controls leave the node.** Nodes no longer render schema Controls. The node body shows only the component's Display, if any.
- **Display export.** A component exports a Display (replacing the current `display` name lookup in the app) that receives the node's data, its evaluation result (including resolved inputs and wired fields), an `edit` and `editFields`, and View state access where needed (fold lines use it today).
- **Displays moved onto components:** the slider control (slider), the point pad (slider2D), the fold-line editor (fold), ghost's paper editor (ghost), and the Frame display (frame). Their schema fields stay in the schema, so the Inspector also shows them, but their special kinds render on the node through the Display.
- **Preview Displays.** Text: "Aa" in its font family, in its fill colour, at a fixed size. Rect, circle, line: the shape at a fixed size in its fill and stroke. All read resolved inputs, so wired values show.
- **Glossary and ADR.** Handle, Display, Inspector and the updated Control and Frame entries are already in `GLOSSARY.md`; ADR 0008 records Handles as closures over edges.

## Testing Decisions

- Good tests check external behaviour through the highest seam: Document, components, selection and results in; Inspector entries, Transactions and evaluation results out. They don't reach into Solid components or internal helpers.
- **Inspector model and edit** (node `--test`): grouping by name plus kind; distinct-value rows linked to the right nodes; partial fields; wired rows read-only and separate from unwired ones; hidden fields excluded; a row edit is one Transaction that applies and undoes together. Prior art: `test/edits.test.js`, `test/transactions.test.js`.
- **Evaluation** (node `--test`): results carry resolved inputs and the wired set; a Handle wired into a Frame reaches the Frame's result apart from its marks; a Frame's `marks` output never contains Handles; existing Documents without Handles evaluate exactly as before (the reference documents). Prior art: `test/evaluate.test.js`, `test/reference-documents.test.js`.
- **Browser** (Playwright, `npm run test:browser`): Inspector toggle and edits; clicking a circle in a Frame selects it and shows its Handle; dragging the Handle moves the circle in one undo step; a wired axis stays locked; slider, slider2D, fold and ghost Displays still edit; previews render. Prior art: `scripts/check-browser-tools.mjs`.
- Handle closures and Displays are tested only through the browser seam, since they're DOM by nature.

## Out of Scope

- A 3D component or orbit controls. The Handle interface must allow them, but none is built here.
- Handles on components other than circle, rect and line.
- Previews for components other than text, rect, circle and line.
- Handles in renderers other than the live Frame display (SVG/PNG/JPEG exports never show Handles).
- Grouping fields with different names that mean the same thing (`radius` vs `size`).
- Rotation Handles.

## Further Notes

- Handle closures can't be serialized, so they never go to the server or to agents; agents learn a node's editable fields from its schema (ADR 0008).
- `old/` may have prior art for on-canvas editing worth reading, but it's reference only.
