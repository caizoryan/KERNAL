# 16: Core as Component versions; Documents hold their versions

**What to build:** A node's `component` becomes an `owner/name`. A Document gains a section mapping each `owner/name` it uses to the Component version it holds; adding, updating and swapping are ordinary Transactions on it. A Component version is immutable (id, parent, who made it, when, its files), stored once in R2 by content hash, never deleted. Core components stay in the repo: a deploy (and `wrangler dev` start) turns each changed one into a new `core/…` version whose parent is the previous one. Browsers load component modules by version id, so module URLs never change and are cached; this replaces the generation-based reload path. New Documents use Core versions. Spec: `.scratch/cloud-and-accounts/spec.md` (Components, Libraries and versions); ADRs 0018, 0019, 0024.

**Blocked by:** 05

**Status:** ready-for-agent

- [ ] Placing a node records its component's `owner/name` and the version the Document holds
- [ ] A Document keeps evaluating with its held version after Core changes
- [ ] Changing a Core component and restarting makes a new version whose parent is the previous one; an unchanged one makes none
- [ ] The same file content is stored once, however many versions and Documents hold it
- [ ] Component modules load from version URLs and are cached
- [ ] Room tests: adding and swapping a version are Transactions and undo
