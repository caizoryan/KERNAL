# 05: Preview Displays for text, rect, circle and line

**What to build:** Text, rect, circle and line export small preview Displays so a node shows its look at a glance, at a fixed size regardless of the mark's real size. Text: "Aa" in its font family and fill colour. Rect, circle, line: the shape in its fill and stroke. Previews read the node's resolved inputs, so an edge-fed colour shows, falling back to node data, and they update whenever those values change (including from the Clock). Spec: `.scratch/handles-inspector-displays/spec.md`.

**Blocked by:** 01, 02

**Status:** resolved

- [x] Each of text, rect, circle and line shows a fixed-size preview on its node
- [x] Text's preview is "Aa" in its typeface and fill colour; size is not shown
- [x] Shapes show their fill and stroke; size is not shown
- [x] A wired colour shows the received value and updates as it changes
- [x] Browser check: a circle with a wired fill shows the received colour in its preview

## Answer

Implemented on branch `handles-inspector-displays`.
