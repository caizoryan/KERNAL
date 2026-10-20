# 04: Managing tracks, and docs

**What to build:** Add, rename and remove tracks from the Display's row names (renaming changes the output name, so edges into it keep working through the rename, or are said to break). Add **Keyframe** and **Track** to `GLOSSARY.md` and a paragraph on `keyframes` to `docs/components.md`. Spec: `.scratch/keyframe-editor/spec.md`.

**Blocked by:** 03

**Status:** resolved

- [x] A new track starts with one key at the playhead
- [x] Renaming a track moves its outgoing edges to the new output name in the same Transaction
- [x] Removing a track removes its outgoing edges in the same Transaction
- [x] Glossary and components docs describe keyframes and tracks

## Comments

- Edges move through two small additions to what a Display receives: `outgoing()` (the `[id, edge]` pairs leaving the node) and a third `extra` argument to `editFields` (operations joined to the same transaction). Documented in `docs/components.md`. Renaming to an empty or already used name is refused (the field reverts); edges stay put while another track still carries the old name.
