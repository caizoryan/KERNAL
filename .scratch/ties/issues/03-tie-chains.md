# 03: Chains of ties

**What to build:** An edge can pass through several ties in turn. An ⌥ line across an already tied edge inserts the new tie into that edge's list at the stretch where the line crossed it, so a tie drawn after an existing one comes after it. A tie's slot order comes from the previous tie's slots, so a chained bundle keeps one order end to end and never twists. Spec: `.scratch/ties/spec.md` (Geometry: Slots).

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] Tying a bundle twice gives a parallel run between the two bars
- [ ] A tie drawn before an existing tie (nearer the outputs) is inserted before it in each edge's list
- [ ] Edges keep the same order through every tie in a chain
- [ ] Node `--test` tests cover insertion index and order inheritance across a two-tie chain
