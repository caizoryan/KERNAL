# 04: Source chips in the Inspector

**What to build:** Every wired input, drawn or a Reference, shows its source in the Inspector as an `@node.output` chip in place of today's greyed read-only value. The chip's × removes the edge (one Transaction). Each wired row also offers "draw as wire" / "make reference", which toggles `reference` on that edge without changing anything else about it. Spec: `.scratch/references/spec.md` (decision 4, "Inspector").

**Blocked by:** 03

**Status:** ready-for-agent

- [ ] A drawn edge's input shows `@source.output`; so does a Reference's
- [ ] × removes the edge and the field's own Control comes back with its value
- [ ] Toggling turns a drawn edge into a Reference (no longer drawn) and back, each one undoable step
- [ ] With several nodes selected, rows behave as today (one row per distinct value), chips included
