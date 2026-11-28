# Radial menu: grilling notes

Reference image: a Figma-style tool wheel (Move, Pen, Text, Frame, Objects, Comment, Actions, More).

## Decided

1. **A launcher, not Tools.** Its wedges are Modes, common components to Add, and Actions. No new "tool" concept; the glossary's _Avoid: tool_ under Mode stands.
2. **Nested rings.** A wedge like "Shapes" opens a new ring of its components when you drag into it.
3. **Selection items.** Actions show up only when the selection makes them possible (e.g. Connect with two nodes selected).
4. **One command list.** The radial menu and the command bar (⌘K) draw on the same Commands (`{ label, kind, run, enabled }`, app/board.js). The menu adds only an arrangement. A behaviour like "add wired into the Frame under the pointer" belongs to the Add command as a variant, not to the menu. Recorded as **Command** in GLOSSARY.md.

5. **Marking menu: hold, move, release.** Holding the trigger opens the menu centred on the pointer. Moving highlights a wedge, crossing into a category opens its ring where you crossed, and releasing on a Command runs it. Releasing near the centre cancels. Releasing without having moved leaves the menu open, so you can click through it instead. An Add lands where the menu was opened.

6. **Triggers: right-click hold and Q hold.** Both open the same menu. A right-click tap opens it in click mode (decision 5), so the browser's context menu no longer shows on the Board. Q must stay a letter wherever typing happens: inputs, the command bar, and Text editing on a Frame. The text editor isn't contenteditable (ADR 0030), so the Board's `typing()` check may miss it.

7. **Right-click targets; Q doesn't.** Right-click follows the file-manager rule: on a node, edge or Frame outside the selection, it selects that thing first; on something already selected, or on empty Board, it keeps the selection. Q never changes the selection, and the pointer only sets where an Add lands. After that, both follow the command bar's existing rules: Actions act on the selection, an Add with edges selected splices into them, and an Add with a lone Frame selected goes into it. The menu has no rules of its own.

8. **First Ring: fixed, 8 compass wedges.** N Selection (a Ring of the Actions on offer, dimmed when nothing is selected), NE Marks, E Frame (adds directly), SE Effects, S More (opens ⌘K), SW Values, W Structure, NW Modes. Wedges never move. One with nothing to offer is dimmed, not removed. The category is called "Marks", not "Shapes", because the glossary avoids "shape".

9. **The arrangement is configurable and separate from Components.** Components never declare a Ring. The app ships a default arrangement (decision 8's layout, with Core components in their Rings), so everything works with no setup. The arrangement is set separately, and that includes the first Ring.

10. **The arrangement is kept per Account.** It follows the person to every Document, tab and Local server, and sits in Account settings next to Trust. Leaning, not yet confirmed: the Local server may edit it too and sync it back (unlike Trust, it isn't a security setting). A component newly added to the Library joins no Ring until it is placed; it is reachable through More (⌘K) meanwhile.

11. **Overflow: Rings hold Rings, then "More…".** Any wedge can be a Ring, nested to any depth. The default arrangement nests so that no Ring has more than 8 wedges (e.g. Effects → Blur, Colour, Texture…). If someone's own arrangement puts more than 8 in a Ring, the 8th wedge becomes "More…", which opens ⌘K filtered to that Ring.

## Open (better settled by a prototype)

- The settings UI for rearranging Rings.
- How wedges show icons, labels and dimmed states.
- The exact default nesting of Effects, Values and Structure.
- Confirm decision 10's leanings: the Local server can edit the arrangement; new Library components join no Ring until placed.

## Flags

- The command bar label "Group selection" makes a Cluster (`ungroup` checks `inCluster`), but in the glossary a Group is a mark. Fix the label when naming wedges.
- In the reference image, V / T / C / F are already taken on the Board (view mode, tune mode, ⇧C connect bar, ⇧F spotlight).
