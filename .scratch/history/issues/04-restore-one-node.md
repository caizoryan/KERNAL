# 04: Restore one node

**What to build:** From a Log position, restore a single node: its entry in `nodes` and the edges into it, as one Transaction named `restore <node> to <when>`. The Document's current component version is kept; fields the current Schema doesn't have are dropped and reported. A node deleted since is brought back. Spec: `.scratch/history/spec.md`.

**Blocked by:** 03

**Status:** ready-for-agent

- [ ] Only that node and its incoming edges change
- [ ] Component versions are untouched
- [ ] Fields missing from the current Schema are dropped and reported
- [ ] A deleted node can be restored
