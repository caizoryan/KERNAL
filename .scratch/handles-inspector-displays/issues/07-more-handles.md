# 07: More Handles: circle radius, rect and line

**What to build:** Round out the Handles from the tracer. Resizing the circle's bounding box from a corner or edge changes its radius. Rect gets a bounding box that moves `x`/`y` and resizes `width`/`height`. Line gets a Handle for each endpoint. Each is live while dragging, one Transaction on release, and leaves wired fields alone. Spec: `.scratch/handles-inspector-displays/spec.md`.

**Blocked by:** 06

**Status:** ready-for-agent

- [ ] Resizing a circle's box changes `radius` (not `x`/`y`); a wired `radius` can't be resized
- [ ] A rect's box moves it and resizes `width`/`height`, each respecting wired fields
- [ ] A line's endpoints drag independently, each respecting wired fields
- [ ] Every Handle gesture is one undo step
- [ ] Browser check: resize a circle and drag a line endpoint, asserting node data
