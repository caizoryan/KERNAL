# 12: Presence

**What to build:** Viewers of a Document see who else has it open, and each other person's selection on the Board in that person's colour. The room already holds every Viewer's View state; it sends Viewers who is here and their selections. View state stays per Viewer and never moves anyone else's view. Spec: `.scratch/cloud-and-accounts/spec.md` (The Document room).

**Blocked by:** 07

**Status:** ready-for-agent

- [ ] The Board shows the usernames of everyone with the Document open, updating as people join and leave
- [ ] Another person's selected nodes are outlined in their colour
- [ ] My pan, zoom and selection are never changed by someone else's
- [ ] Room test: Viewers receive presence when others connect, select and disconnect
