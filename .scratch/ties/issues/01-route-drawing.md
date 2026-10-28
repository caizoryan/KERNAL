# 01: Draw edges along a route

**What to build:** Prefactor. An edge is drawn and hit-tested along a route: its output port, any number of points in between, then its input port. Band select and the mute dot sample the whole route. With no points in between, every edge draws, selects and mutes exactly as today. Spec: `.scratch/ties/spec.md` (Geometry, Rendering).

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Route geometry lives in a DOM-free core module with Node `--test` tests
- [ ] An edge with no ties produces the same path string as today's S-curve
- [ ] Band select and the mute dot use points along the route
- [ ] No visible change on any existing Document
