---
status: accepted
---

# Styled text is Runs, laid out on baselines

A text node may style slices of its text: weight, italic, fill, font family, font size and leading. They are stored in node data as **Runs**, `runs: [{ text, weight?, fontStyle?, fill?, fontFamily?, fontSize?, leading? }]`, each holding only what differs from the node's own fields, which stay the defaults. `text` stays, always the plain concatenation of the Runs, so wired strings, the Inspector's text field and agents that only write `text` keep working; a change to `text` alone is applied as a diff, so Runs outside the changed range keep their styles. `runs` is a schema field of kind `"runs"`.

Text layout becomes baseline-based and keeps every character, one layout for canvas, SVG and the editor:

- The first baseline is `y` plus the largest em-box ascent in the first line. For one size that is where canvas already drew, so canvas renders and raster exports don't move.
- Each later line sits below the one above by the largest leading among its slices (InDesign's rule); a slice without its own leading uses the node's.
- Spaces are drawn as typed instead of collapsing, so every source offset has a caret position.
- Canvas draws with `textBaseline = "alphabetic"` and SVG writes `y` at the baseline with `<tspan>`s per Run, never `dominant-baseline`, whose meaning differs between browsers and editors. This ends the 0.13em gap between the canvas and SVG renderers (canvas drew at the em-box top, SVG at the font's ascent).

Spec: `.scratch/text-editing/spec.md`.

## Considered Options

- **ProseMirror JSON in node data**: no conversion, but the Document format would be tied to ProseMirror's schema.
- **Markdown in `text`**: readable and wireable, but it can't say a slice's colour or size.
- **Fixed points between lines whatever the sizes**: a predictable grid, but a large slice collides with the line above. Per-slice leading, largest in the line, keeps the grid when sizes match and makes room when they don't.
- **Font ascent for the first baseline** (what SVG used): accented capitals fit the box, but every canvas render and raster export would move down.

## Consequences

- SVG Frames' text moves up to where canvas draws it; text with runs of spaces gets slightly wider.
- Every renderer and the editor read one layout result, so they can't disagree again.
