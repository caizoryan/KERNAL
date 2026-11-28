# 06: Overflow to More…

**What to build:** A Ring whose arrangement holds more than 8 wedges shows the first 7 and turns the 8th into **More…**. Picking More… opens the command bar filtered to the Commands in the rest of that Ring. The default arrangement never overflows; this is for arrangements people change themselves. See `.scratch/radial-menu/spec.md` (Solution 7).

**Blocked by:** 03 (Nested Rings and the default arrangement).

**Status:** ready-for-human (implemented, awaiting review)

- [x] A Ring with 9 or more wedges shows 7 plus More…
- [x] Picking More… opens the command bar listing only that Ring's remaining Commands
- [x] A Ring with exactly 8 wedges shows all 8 and no More…
- [x] Ring model tests: overflow at 9 and above, with More… carrying the remaining Command ids
