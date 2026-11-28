# 04: Selection Ring, targeting and dimming

**What to build:** The Radial menu follows the selection. Right-click on a node, edge or Frame outside the selection selects it before the menu opens; on something already selected, or on empty Board, the selection is kept. The Selection wedge opens a Ring of only the Actions on offer for the selection, in arrangement order, and is dimmed (but stays in place) when nothing is selected. Anywhere else, a wedge whose Command is not on offer, or whose id is not present (a component no longer in the Library), is dimmed and can't be picked. An Add from the menu follows the command bar's rules: with edges selected it splices into them, with a lone Frame selected a mark component goes into it, otherwise it lands where the menu was opened. See `.scratch/radial-menu/spec.md` (Solution 4, 6).

**Blocked by:** 02 (Right-click flick runs a Command from the first Ring).

**Status:** ready-for-human (implemented, awaiting review)

- [x] Right-click on an unselected node selects it, then opens the menu; on a selected node the whole selection is kept
- [x] Right-click on an edge selects it, and an Add from the menu splices into it
- [x] Right-click on empty Board keeps the selection
- [x] With two nodes selected, the Selection Ring offers Connect; with nothing selected the Selection wedge is dimmed and can't be picked
- [x] A dimmed wedge never moves its neighbours
- [x] With a lone Frame selected, an Add of a mark component goes into the Frame
- [x] Ring model tests: the Selection Ring with nothing selected and with two nodes selected; arrangement order kept; dimming for a Command not on offer and for an unknown id
