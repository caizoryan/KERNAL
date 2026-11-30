# 05: Make a Branch

**What to build:** From a Log position (or the live Document), make a Branch: the Document's Durable Object clones its copy at those heads, a new Document is created with that copy, owned by the person branching, and the Document index records `branchedFrom: { document, heads }`. Anyone who can open the Document can branch it. The Branch syncs to Local servers like any Document. Spec: `.scratch/history/spec.md`.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] A test confirms the clone keeps history up to the branch point
- [ ] The Branch is owned by whoever made it, with its own name
- [ ] A viewer of a shared Document can branch it
- [ ] Deleting the original leaves the Branch working with a broken `branchedFrom`
