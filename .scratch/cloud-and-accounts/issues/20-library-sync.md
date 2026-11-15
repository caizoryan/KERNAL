# 20: Library sync with conflict copies

**What to build:** A Local server's Library and the cloud's sync: versions by collecting all of them; Draft files file by file, where a file changed on one side only takes that side, and a file changed on both while apart keeps both, the other saved beside it as `<name>.conflict-<where>-<when>.<ext>`, and the person is told. Spec: `.scratch/cloud-and-accounts/spec.md` (Components, Libraries and versions); ADR 0017.

**Blocked by:** 17, 14

**Status:** ready-for-agent

- [ ] Library tests: versions made on either side end up on both
- [ ] Library tests: a Draft file changed on one side syncs; changed on both, both copies exist after sync
- [ ] Agents can resolve a conflict with read, write and remove
- [ ] A Local Worker and a cloud Worker sync a Library (Miniflare)
