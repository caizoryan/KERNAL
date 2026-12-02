# 09: Unified SVG tree engine, adapter point editor, and vector components

**What to build:** Build `sdk/svg.js` (unifying SVG tree walking, mark conversion, style cascade, and XML serialization) and `sdk/point-editor.js` (an adapter-based Anchor/Control-point editor eliminating `isPath` branching and parsing paths once per render), then port `core/svg`, `core/polygon`, `core/line`, `core/arc`, `core/union`, `core/intersections`, `core/trim`, `core/squiggle`, `core/clip`, `core/mask`, and related vector components.

**Blocked by:** 07: Component SDK core and 10 anchor components

**Status:** ready-for-agent

- [ ] `sdk/svg.js` exposes one tree traversal powering mark extraction, element selection, and normalized SVG serialization (ADR 0033)
- [ ] `sdk/point-editor.js` drives both path and polygon point editing (select/move Anchors and Control points, toggle corner/smooth, add/delete points, pen draw, open/close) through a shared adapter interface
- [ ] `core/svg` keeps its drawing as a tree in node data, lets viewers double-click into individual SVG elements and paths, and switches back to read-only when its `svg` input is wired
- [ ] Vector boolean/shape components (`core/union`, `core/intersections`, `core/polygon`, `core/trim`, `core/squiggle`, etc.) reuse `sdk/geometry` and cache heavy polygon operations to avoid duplicate work
