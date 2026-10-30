# 04: Source chips in the Inspector

**What to build:** Every wired input, drawn or a Reference, shows its source in the Inspector as an `@node.output` chip in place of today's greyed read-only value. The chip's × removes the edge (one Transaction). Each wired row also offers "draw as wire" / "make reference", which toggles `reference` on that edge without changing anything else about it. Spec: `.scratch/references/spec.md` (decision 4, "Inspector").

**Blocked by:** 03

**Status:** resolved

- [x] A drawn edge's input shows `@source.output`; so does a Reference's
- [x] × removes the edge and the field's own Control comes back with its value
- [x] Toggling turns a drawn edge into a Reference (no longer drawn) and back, each one undoable step
- [x] With several nodes selected, rows behave as today (one row per distinct value), chips included

**Notes:** inspect() rows now carry `source` (chip text), `reference` and `edges`, and rows of different sources never share; `setReference` in core/edits.js toggles the flag; the Inspector draws a chip with x (removeEdges) and a "draw as wire" / "make reference" button in place of the read-only value. Tests in test/inspector.test.js. Not verified by hand in the browser (chip layout/CSS; multi-selection chips only covered by model tests). Variable sources (`@name`) are labelled, but evaluating Variable References is a later ticket.
