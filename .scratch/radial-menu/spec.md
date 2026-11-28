# Spec: The Radial menu

Status: ready-for-agent

Read first: `GLOSSARY.md` (Command, Radial menu, Mode, Frame, Mark, Cluster, Account, Local server, Library, Core, Component, Trust, View state), `docs/adr/0002-view-state-on-server-per-viewer.md`, `docs/adr/0022-the-local-server-is-a-copy-of-your-account.md`, `docs/adr/0023-ask-before-running-others-component-code.md`, `.scratch/radial-menu/grilling.md` (the decisions this spec comes from).

## Problem Statement

Adding a common node or running a common Action means opening the command bar (⌘K), typing, and choosing from a list, and the new node lands in the middle of the view, not where I was looking. Actions that depend on the selection (connect, swap, spotlight) are buried among every component in the Library. My hands already know where things are in design tools; nothing on the Board can be reached by direction and muscle memory.

## Solution

A **Radial menu**: Commands laid out around the pointer.

1. **Opening it.** Hold right-click, or hold Q, anywhere on the Board. The menu opens centred on the pointer.
2. **Picking.** Moving toward a wedge highlights it. Crossing into a wedge that is a Ring opens that Ring centred where the pointer crossed. Releasing on a Command runs it. Releasing near the centre cancels. Releasing without having moved leaves the menu open so it can be clicked through instead; Esc or a click outside closes it.
3. **One command list.** The Radial menu shows the same Commands as the command bar, with the same rules for when an Action is on offer and what an Add does. The menu adds only an arrangement and a position.
4. **Targeting.** Right-click on a node, edge or Frame outside the selection selects it first; on something already selected, or on empty Board, it keeps the selection. Q never changes the selection. An Add lands where the menu was opened, unless the command bar's rules place it elsewhere (spliced into selected edges, or into a lone selected Frame).
5. **The default first Ring.** Eight fixed wedges by compass position: N Selection, NE Marks, E Frame, SE Effects, S More, SW Values, W Structure, NW Modes.
   - **Selection** is a Ring of the Actions on offer for the selection; dimmed when nothing is selected.
   - **Marks**, **Effects**, **Values**, **Structure** are Rings of Core components to Add.
   - **Frame** adds a Frame directly.
   - **More** opens the command bar.
   - **Modes** is a Ring of normal, view and tune.
6. **Fixed positions.** A wedge never moves because of the selection. A wedge whose Command is not on offer, or no longer exists, is dimmed and can't be picked. The Selection Ring is the one exception: it lists only Actions on offer.
7. **Nesting and overflow.** Any wedge may be a Ring, to any depth. The default arrangement nests so that no Ring has more than 8 wedges. When a Ring in someone's arrangement holds more than 8, its 8th wedge becomes **More…**, which opens the command bar filtered to the rest of that Ring.
8. **Arranged per Account.** Which Commands sit in which Ring, and where, is set per Account, starting from a default that ships with the app. Components never choose their Ring. A component newly added to the Library joins no Ring; it is reachable through More until placed.

## User Stories

1. As a person on the Board, I want to hold right-click to open a menu at the pointer, so that common Commands are one gesture away.
2. As a person on the Board, I want to hold Q to open the same menu, so that I can use it from the keyboard and a trackpad.
3. As a person on the Board, I want the menu centred on the pointer, so that every wedge is the same short distance away.
4. As a person using the Radial menu, I want the wedge in the direction I move to highlight, so that I know what release will do.
5. As a person using the Radial menu, I want moving into a Ring's wedge to open that Ring where I crossed, so that I can keep going in one motion.
6. As a person using the Radial menu, I want releasing on a Command to run it, so that picking is one press, one move, one release.
7. As a person using the Radial menu, I want releasing near the centre to cancel, so that I can change my mind without side effects.
8. As a person who has learnt the layout, I want to flick without waiting for the menu to draw, so that frequent Commands become a reflex.
9. As a new person, I want a press and release without moving to leave the menu open, so that I can click through it while learning.
10. As a person with the menu open in click mode, I want Esc or a click outside to close it, so that I can back out.
11. As a person, I want Q to type a q in any input, the command bar, and when editing text on a Frame, so that the menu never steals my typing.
12. As a person, I want right-click on an unselected node to select it before the menu opens, so that its Actions act on what I clicked.
13. As a person, I want right-click on something already in my selection to keep the whole selection, so that I can act on several nodes at once.
14. As a person, I want right-click on an edge to select that edge, so that an Add from the menu splices into it.
15. As a person, I want right-click on empty Board to keep my selection, so that I can add something near the selection without losing it.
16. As a person, I want Q never to change my selection, so that I can open the menu over a node without picking it up.
17. As a person, I want a component added from the menu to land where I opened the menu, so that it appears where I was looking.
18. As a person with edges selected, I want an Add from the menu to splice into them, as the command bar does, so that the two never disagree.
19. As a person with a lone Frame selected, I want an Add of a mark component to go into that Frame, as Enter on a lone Frame does, so that the two never disagree.
20. As a person, I want holding ⇧ as I release to give the same variant as ⇧⏎ in the command bar, so that "one per connection" and "replace" are reachable from the menu too.
21. As a person with two nodes selected, I want Connect in the Selection Ring, so that I can connect them without the keyboard.
22. As a person with nothing selected, I want the Selection wedge dimmed but in place, so that my muscle memory for other wedges isn't disturbed.
23. As a person, I want the Selection Ring to list only Actions on offer, so that it is short and every wedge works.
24. As a person, I want the Marks Ring to hold circle, rect, line, polygon, arc, path, text and image by default, so that the basic marks are one flick away.
25. As a person, I want Frame on the first Ring, so that starting a piece of work is one flick.
26. As a person, I want Effects, Values and Structure Rings by default, so that common components are reachable with no setup.
27. As a person, I want the Modes Ring to switch to normal, view or tune, so that Modes are reachable without remembering S, V and T.
28. As a person, I want switching Mode to be a Command, so that it is also in the command bar.
29. As a person, I want More on the first Ring to open the command bar, so that anything not on the menu is one step away.
30. As a person, I want a Ring with more than 8 Commands to end in More… that opens the command bar filtered to the rest, so that big Rings stay usable.
31. As a person, I want the default Effects Ring nested into smaller Rings, so that no default Ring needs More….
32. As a person, I want a wedge whose Command isn't on offer to be dimmed, not removed, so that wedges never shift.
33. As a person, I want a wedge whose component has left my Library to be dimmed, so that my arrangement keeps its shape.
34. As a person, I want to change which Commands sit in which Ring, so that the menu fits how I work.
35. As a person, I want my arrangement to follow me to every Document, so that my muscle memory works everywhere.
36. As a person on my Local server, I want my arrangement there too, so that the menu works offline.
37. As a person, I want to reset my arrangement to the default, so that I can recover from a bad change.
38. As a person who has never changed the arrangement, I want the default, so that the menu works with no setup.
39. As a person who adds a component to my Library, I want it not to appear in any Ring until I place it, so that wedges I know never shift.
40. As a person who adds a component to my Library, I want it in the command bar at once, so that I can use it before placing it.
41. As a person with a component from someone I don't trust, I want the menu to behave as the command bar does, so that the Radial menu is no way around Trust.
42. As a component author, I want my component to need nothing to appear in someone's Radial menu, so that the arrangement is the person's, not mine.
43. As a person reading the menu, I want each wedge to show the Command's icon and label, so that I can learn the layout.
44. As a person using an agent, I want my arrangement readable and writable through the API, so that an agent can rearrange it for me.

## Implementation Decisions

- **One command list.** Every Command gets a stable id. An Add's id is its component's `owner/name`. Each Action gets a short fixed id (connect, swap, spotlight, mode-view, …). The command bar keeps its labels; the arrangement refers to ids only. The Board builds the list once and both the command bar and the Radial menu read it.
- **Mode Actions.** Switching to normal, view and tune become Actions on the list, so they appear in both the Radial menu and the command bar.
- **Add takes a place.** An Add Command's run accepts an optional Board point. The Radial menu passes the point where it opened; the command bar passes none and keeps the middle of the view. The existing rules (splice into selected edges, into a lone selected Frame, ⇧ for each/replace) run before the point is used, unchanged.
- **Ring model (new pure module in core).** Given the Command list (with each Command's on-offer state), an arrangement, and nothing else, it returns the Ring to show at a given path: its wedges in order, each a Command or a Ring, with a label, icon reference, and whether it is dimmed. It applies:
  - the Selection Ring: only Actions on offer, in arrangement order;
  - dimming for Commands not on offer or not present;
  - overflow: more than 8 wedges makes the 8th a More… that carries the remaining Command ids;
  - an arrangement entry with an unknown id is kept and dimmed, never dropped.
- **Gesture resolver (new pure module).** Given the Ring layout and a sequence of pointer points relative to where the menu opened, it returns the current state: which wedge is highlighted, which Rings are open (and their centres), and on release the outcome: run a Command (with the ⇧ state), cancel, or stay open in click mode. Wedge choice is by angle from the current Ring's centre, outside a dead zone around it. A move that crosses a Ring wedge's outer edge opens that Ring.
- **Arrangement shape.** A tree. A Ring is `{ label, icon?, wedges }`; a wedge is a Command id or a Ring. The first Ring is a Ring with 8 wedges in compass order starting at N. The special wedges Selection and More are wedge kinds, not Commands.
- **Default arrangement** ships with the app as data, with Core components only. Effects, Values and Structure are nested so that no Ring has more than 8 wedges; the implementer picks the sub-Rings from the Core components present.
- **Stored per Account.** The Worker stores the arrangement per Account, as it stores Trust, with an API to read it, write it, and reset it (reading with nothing stored returns the default). The Local server syncs it with the rest of the Account. Unlike Trust, it may be written on the Local server too; the last write wins. Its API is open to API keys, so agents can rearrange it.
- **Editing in v1.** Account settings shows the arrangement read-only with a Reset to default button; changes are made through the API (by an agent, or by hand). A visual editor comes from the prototype (see Out of Scope).
- **Board wiring.** Right-click on the Board no longer shows the browser's context menu. Right-click hold and Q hold open the Radial menu; Q is ignored wherever the Board already ignores keys while typing, and also while Text editing on a Frame. Right-click applies the targeting rule (select the thing under the pointer if it is outside the selection) before opening.
- **The Radial menu is View state only while open.** Nothing about an open menu is stored or shared with other Viewers.

## Testing Decisions

- Good tests here check what a person would see or get: which wedges a Ring shows and which are dimmed, and which Command a pointer path picks. They don't check how the modules are built inside.
- **Ring model:** tests for the default arrangement (8 wedges, compass order); the Selection Ring with nothing selected, with two nodes selected (Connect on offer), and in arrangement order; dimming of a Command not on offer and of an unknown id; overflow at 9 and more (More… carries the rest); a nested Ring; a new Library component appearing in no Ring.
- **Gesture resolver:** tests for a flick straight to a first-Ring Command; a flick through a Ring into a Command; release near the centre (cancel); release without moving (click mode); the dead zone; ⇧ held at release; crossing back into the centre of an opened Ring.
- Both modules are pure and need no browser. Prior art: `test/board-layout.test.js` and `test/focus.test.js` for pure core modules; `test/command-bar.test.js` for testing the command list's filtering.
- Not tested beyond what exists today: the arrangement API in the Worker and the Board wiring (right-click, Q, targeting, placement). They are thin glue over the tested modules and the command bar's existing rules.

## Out of Scope

- A visual editor for rearranging Rings (dragging wedges, making Rings). Prototype it first.
- The final look of wedges: icons, label placement, dimmed and highlighted styles, animation. v1 uses the components' existing icons and plain labels; the prototype settles the rest.
- Per-Document arrangements, and sharing an arrangement between Accounts.
- Components declaring their own Ring.
- Placing newly added Library components in a Ring automatically.
- Touch and pen input.
- A "Tool" concept (drawing marks directly in a Frame by dragging). The Radial menu only launches Commands.

## Further Notes

- **Assumed, not yet confirmed by the person:** the Local server may write the arrangement (not only read it, as with Trust), and new Library components join no Ring until placed. Both came up while grilling and were left as leanings.
- **Naming clash in code:** `core/mark-rings.js` uses "ring" for a mark's outline points. The new modules should be named after the Radial menu so the two aren't confused.
- **Label to fix while giving Actions ids:** the command bar's "Group selection" makes a Cluster, but in the glossary a Group is a mark. Rename the label to say Cluster.
- **Reference:** the Figma-style tool wheel the person shared shows the look, but its contents (Move, Pen, Comment) and its shortcuts (V, T, C, F) don't apply here: the Board has no Tools, and those keys are taken.
