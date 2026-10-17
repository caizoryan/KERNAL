# 06: Marks and renderers

**What to build:** The graphic language is complete for the first implementation: circle, rect, line, text, image and group marks, in points. A hand-written SVG renderer joins Canvas; each Frame chooses its renderer in node data. Frames export to SVG, and to PNG or JPEG at a chosen DPI.

**Blocked by:** 01 (Tracer bullet: one Document end to end)

**Status:** ready-for-agent

- [ ] All six mark types render identically in spirit through Canvas and SVG; group marks apply their transform to children
- [ ] A Frame's renderer (Canvas or SVG) is a node data setting
- [ ] A Frame exports SVG
- [ ] A Frame exports PNG and JPEG at a chosen DPI (points scaled by DPI/72)
- [ ] No p5, q5 or PDF library is used
