# 03: Nested Rings and the default arrangement

**What to build:** Moving across a Ring wedge's outer edge opens that Ring, centred where the pointer crossed, and the gesture continues inside it, to any depth; releasing on a Command in a nested Ring runs it. Moving back into an opened Ring's centre returns toward its parent. The full default arrangement ships with Core components only: Marks (circle, rect, line, polygon, arc, path, text, image), Effects nested into smaller Rings, Values, Structure, and Modes (normal, view, tune). No default Ring holds more than 8 wedges; the implementer picks the sub-Rings from the Core components present. See `.scratch/radial-menu/spec.md` (Solution 5, 7; Default arrangement).

**Blocked by:** 02 (Right-click flick runs a Command from the first Ring).

**Status:** ready-for-human (implemented, awaiting review)

- [x] Crossing into Marks opens the Marks Ring where the pointer crossed; releasing on circle adds a circle where the menu was opened
- [x] A flick through two levels (e.g. Effects → a sub-Ring → a component) runs that Add
- [x] The Modes Ring switches Mode
- [x] Every default Ring has at most 8 wedges, and every wedge names a Core component or Action that exists
- [x] Ring model tests: a nested Ring is returned for a path
- [x] Gesture resolver tests: a flick through a Ring into a Command; crossing back into an opened Ring's centre
