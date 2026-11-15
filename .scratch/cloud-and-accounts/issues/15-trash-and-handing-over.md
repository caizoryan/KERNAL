# 15: Trash and handing over

**What to build:** Deleting a Document moves it to the Owner's trash, restorable for 30 days and then gone; it disappears from everyone's Documents page and Local servers drop their copies. The Owner can hand a Document to someone with edit, who becomes its Owner. Spec: `.scratch/cloud-and-accounts/spec.md` (User stories 22, 23, 25).

**Blocked by:** 10

**Status:** ready-for-agent

- [ ] Only the Owner can delete; a deleted Document leaves every Documents page and closes open tabs
- [ ] The Owner can restore it from the trash within 30 days; after that it is removed
- [ ] Local servers drop deleted Documents' copies
- [ ] The Owner can hand a Document to someone with edit; the old Owner keeps edit
- [ ] Access tests cover delete and hand over
