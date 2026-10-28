# 08: Copy, paste and duplicate keep ties

**What to build:** The clipboard carries every tie held by at least one copied edge; paste inserts new ties offset like the nodes and points the pasted edges at them (today paste copies the old edge whole, which would keep the original tie ids). Duplicate gives inside edges (both ends duplicated) copied, offset ties holding only inside edges, while outside edges (one end left behind) keep the original ties, so a duplicated node joins the existing bundle. Spec: `.scratch/ties/spec.md` (Edits: copy/paste/duplicate).

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] Copy and paste of a tidied subgraph pastes it equally tidy, with new tie ids
- [ ] Pasting into another Document works
- [ ] Duplicating a reviewer fed by a bundle adds its edges to that bundle
- [ ] No pasted or duplicated edge points at a tie that wasn't meant for it
- [ ] Node `--test` tests cover paste remapping and duplicate's inside/outside split
