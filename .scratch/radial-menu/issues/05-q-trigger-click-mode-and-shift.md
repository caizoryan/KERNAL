# 05: Q trigger, click mode and ⇧

**What to build:** Holding Q opens the same Radial menu at the pointer, without changing the selection. Q stays a letter wherever the Board already ignores keys while typing (inputs, the command bar) and also during Text editing on a Frame, whose editor is not a contenteditable. Pressing and releasing (right-click or Q) without moving leaves the menu open in click mode: wedges can be clicked, a Ring wedge opens its Ring, and Esc or a click outside closes it. Holding ⇧ as the gesture is released (or as a wedge is clicked) gives the same variant as ⇧⏎ in the command bar. See `.scratch/radial-menu/spec.md` (Solution 1, 2, 4; Board wiring).

**Blocked by:** 02 (Right-click flick runs a Command from the first Ring).

**Status:** ready-for-human (implemented, awaiting review)

- [x] Holding Q opens the menu at the pointer; the selection is unchanged before and after
- [x] Q types a q in an Inspector row, the command bar, and while Text editing on a Frame
- [x] Release without moving leaves the menu open; clicking a wedge runs it or opens its Ring
- [x] Esc or a click outside closes an open menu with no change
- [x] ⇧ held at release with edges selected adds one node per connection, as ⇧⏎ does
- [x] Gesture resolver tests: release without moving gives click mode; ⇧ at release is reported with the picked Command
