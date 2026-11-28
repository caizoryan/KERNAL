# 02: Right-click flick runs a Command from the first Ring

**What to build:** The tracer bullet for the Radial menu. Holding right-click on the Board opens the default first Ring centred on the pointer, with its eight compass wedges (Selection, Marks, Frame, Effects, More, Values, Structure, Modes). The browser's context menu no longer shows on the Board. Moving outside a dead zone highlights the wedge in that direction; releasing on a Command runs it; releasing near the centre cancels. In this ticket only the direct wedges need to work: Frame adds a Frame where the menu was opened, and More opens the command bar. Ring wedges show but don't open yet. This ticket introduces the two pure modules from the spec, the Ring model and the gesture resolver, for a single level, along with the arrangement's tree shape and the default arrangement as data. See `.scratch/radial-menu/spec.md`.

**Blocked by:** 01 (One command list with stable ids).

**Status:** ready-for-human (implemented, awaiting review)

- [x] Right-click hold on the Board opens the first Ring at the pointer; no browser context menu appears on the Board
- [x] Wedges sit at fixed compass positions starting at N, each showing its Command's icon and label
- [x] Moving highlights the wedge by angle; within the dead zone nothing is highlighted
- [x] Releasing on Frame adds a Frame where the menu was opened, as one Transaction
- [x] Releasing on More opens the command bar
- [x] Releasing near the centre closes the menu with no change
- [x] Ring model tests: the default first Ring has 8 wedges in compass order
- [x] Gesture resolver tests: a flick to a first-Ring Command picks it; release in the dead zone cancels
