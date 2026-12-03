# 09: Unified SVG tree engine, adapter point editor, and vector components

**What to build:** Build `sdk/svg.js` (unifying SVG tree walking, mark conversion, style cascade, and XML serialization) and `sdk/point-editor.js` (an adapter-based Anchor/Control-point editor eliminating `isPath` branching and parsing paths once per render), then port `core/svg`, `core/polygon`, `core/line`, `core/arc`, `core/union`, `core/intersections`, `core/trim`, `core/squiggle`, `core/clip`, `core/mask`, and related vector components.

**Blocked by:** 07: Component SDK core and 10 anchor components

**Status:** done

- [x] `sdk/svg.js` exposes one tree traversal powering mark extraction, element selection, and normalized SVG serialization (ADR 0033)
- [x] `sdk/point-editor.js` drives both path and polygon point editing (select/move Anchors and Control points, toggle corner/smooth, add/delete points, pen draw, open/close) through a shared adapter interface
- [x] `core/svg` keeps its drawing as a tree in node data, lets viewers double-click into individual SVG elements and paths, and switches back to read-only when its `svg` input is wired
- [x] Vector boolean/shape components (`core/union`, `core/intersections`, `core/polygon`, `core/trim`, `core/squiggle`, etc.) reuse `sdk/geometry` and cache heavy polygon operations to avoid duplicate work

## Comments

`walkSvgTree` reads Marks and selectable elements together. `serializeSvg` uses the same tree walker to normalize what the Inspector displays. The generic `fieldOperations` seam reconciles imported SVG text into the stored tree in the same Transaction. `mountPointEditor` takes a geometry adapter, a matrix, and a field-edit callback, and is shared by Core path, polygon, and SVG elements. `markShapes`, `markLines`, and `memoMarkGeometry` share curve sampling and reuse expensive results across styling edits.

Six SDK tests cover traversal, editing, reconciliation and vector geometry. In Chrome, dragged an imported SVG Anchor, checked the new path in the Inspector, imported and opened a polygon, opened Core polygon's editor, inserted a path Anchor, and confirmed wiring the SVG input disabled element editing. No browser console errors were reported.
