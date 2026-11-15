# 12: Presence

**What to build:** Viewers of a Document see who else has it open, and each other person's selection on the Board in that person's colour. The room already holds every Viewer's View state; it sends Viewers who is here and their selections. View state stays per Viewer and never moves anyone else's view. Spec: `.scratch/cloud-and-accounts/spec.md` (The Document room).

**Blocked by:** 07

**Status:** resolved

- [x] The Board shows the usernames of everyone with the Document open, updating as people join and leave
- [x] Another person's selected nodes are outlined in their colour
- [x] My pan, zoom and selection are never changed by someone else's
- [x] Room test: Viewers receive presence when others connect, select and disconnect

## Comments

- Built: `core/presence.js` (stable per-username colour, who-is-here, others' selections), room tracks presence per Account (one person for several tabs; signed-out/headless Viewers are nobody; announced only on change; follows node renames), `presence` message over the channel (read-only signal, never applied to my View state), `app/presence.js` names list, and coloured rings/strokes for others' nodes, edges and ties on the Board. Room, Board and Worker tests added and passing.
- Not verified in a real browser: the visual rendering (rings, names list) was not checked by hand/headless. Cross-Account visibility waits on sharing (ticket 10); until then, two tabs of one Account show nothing (you are excluded from your own list).
