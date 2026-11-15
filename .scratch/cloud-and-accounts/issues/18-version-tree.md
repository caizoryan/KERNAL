# 18: Version tree: add, Duplicate, update prompts, swap

**What to build:** Add a component from a Document shared with you to your Library, keeping its `owner/name`; Duplicate one into a new component under your own username. Versions record who made them and when, and are labelled that way. When an editor opens a Document and their Library holds a version descending from one the Document holds, the Document offers to update it; "not now" is remembered per Document. People with view are never offered updates. A Document can be swapped deliberately to a sibling version. Spec: `.scratch/cloud-and-accounts/spec.md` (Components, Libraries and versions); ADR 0019.

**Blocked by:** 17, 10

**Status:** ready-for-agent

- [ ] Library tests: descendants and siblings in the version tree; add keeps `owner/name`; Duplicate makes a new name with no link back
- [ ] An editor is offered an update only for descending versions, and "not now" stops the offer for that Document
- [ ] Someone with view is never offered updates
- [ ] Updating and swapping are undoable Transactions
- [ ] Two Accounts each making a version of the same component get siblings, and neither is offered the other's as an update
