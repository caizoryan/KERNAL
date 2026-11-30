# SVG editor Handle

Status: ready-for-agent

The svg component's Handle becomes a full SVG editor; the path component shares its point editor. Decisions: ADR 0033; terms: Point editing, Anchor, Control point, SVG element (GLOSSARY.md).

## Model

- Node data holds the drawing as a parsed element tree (from `core/svg-marks.js`'s parser). Marks are made from the tree, not the text.
- The `svg` field is an import: typing/pasting text, or a wired `svg` input changing, re-parses and replaces the tree (hand edits lost). The Inspector shows the tree serialised back to text.
- Wired `svg` → editor read-only; the wired text is drawn.
- Elements inside `<g transform>` / nested svg are edited in their own coordinates (pointer mapped through the inverse of their matrix and the node's viewBox/x/y/width/rotation).

## Levels (like Entering a group)

1. Node selected: existing box (move / scale / rotate).
2. Double-click → svg entered: click selects an SVG element (any kind); drag moves it; Delete removes it. Esc → level 1.
3. Double-click a **path**, **polygon** or **polyline** element → Point editing for it. Esc → level 2. Other element kinds (rect, circle, ellipse, line) do not enter point editing.

## Point editing (shared core editor, used by `path` and `svg`)

Extend `core/path-edit.js` (pure, tested) and a shared mounted editor; `components/path/path.js` switches to it.

- Move Anchors / Control points (existing `movePathPoint`).
- Add: click on a segment splits it at that t, shape kept (de Casteljau for C/Q; L split; A split via its centre form or convert to C).
- Remove: Delete/Backspace removes selected Anchors; neighbouring segments rejoin (curve kept as best fit or simple join — pick simple join for v1).
- Corner ↔ smooth: double-click an Anchor (or ⌥-drag out of it) to pull out / collapse Control points; ⌥-drag a Control point breaks the mirror.
- Multi-select: ⇧-click toggles, drag on empty space marquees; drag moves all selected; arrows nudge (1pt, ⇧ 10pt).
- Pen: a pen mode draws a new path (click = corner Anchor, drag = smooth Anchor), clicking the first Anchor closes it; Enter/Esc ends it. Pen can also extend an open subpath from an end Anchor, and close/open a subpath. In svg, the new path is added to the tree with the last-selected element's fill/stroke, else black 1pt stroke, no fill.
- Every drag / keypress run is one Transaction (one Undo).

### Polygons and polylines

Their `points` list is edited directly (every point is an Anchor, no Control points): move, add (click on an edge inserts a point there), remove (a polygon keeps ≥ 3 points, a polyline ≥ 2), multi-select / marquee / nudge. Corner ↔ smooth does not apply. Pen: extending from a polyline's end Anchor appends points; clicking a polyline's first point closes it into a polygon, and "open" on a polygon turns it into a polyline (cut after the selected point).

## Not in v1

- Point editing of rect/circle/ellipse/line (no convert-to-path).
- Editing text, gradients, filters, clip paths (not read by the parser).

## Tests

Pure functions in `core/path-edit.js` (split, remove, smooth/corner, close/open) and tree import/serialise round-trip: unit tests, targeted (`node --test test/path-edit.test.js test/svg*.test.js`).
