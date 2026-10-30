# 08: Broken and mismatched References

**What to build:** A Reference may name a node or Variable that doesn't exist (ADR 0011). Deleting a node removes its drawn edges and every edge into it, but leaves References from it in place. A Reference is live only if its source exists and its kind matches the input's kind; one that isn't live is treated like a muted edge (the input falls back to node data and isn't listed as wired), and evaluation reports it with a reason, `missing` or `kind`. Its chip and its port marker are red, with the reason on hover. It works again as soon as a source of that name exists: undo, paste, or renaming another node to that name. Spec: `.scratch/references/spec.md` (decisions 7, 11, "Evaluation", "Copy, paste, delete").

**Blocked by:** 02, 04

**Status:** ready-for-agent

- [ ] Deleting a referenced node leaves its References, red, with the inputs back on their own values
- [ ] Undoing the delete makes them live again
- [ ] Renaming another node to the missing name makes them live
- [ ] A Reference whose source output kind no longer matches shows `kind` and is ignored
- [ ] Node `--test` tests cover live/broken evaluation, the reasons, and removeNodes keeping References
