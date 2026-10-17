# 05: Evaluation core

**What to build:** Evaluation becomes the full, articulated pipeline: a change marks downstream nodes dirty, dirty work coalesces into one tick, nodes evaluate in topological order, and inputs are resolved with the old semantics. Failures are contained: one broken node never breaks the graph. Component files are discovered from the components folder and reloaded on browser reload.

**Blocked by:** 01 (Tracer bullet: one Document end to end)

**Status:** ready-for-agent

- [ ] Only nodes downstream of a change re-evaluate, once per tick, in topological order
- [ ] Typed slots take the last matching value or the schema default; collect slots accumulate in edge order; `ANY` merges; `COLLECTS` groups by key
- [ ] A cycle marks its nodes as errored without crashing; a throwing transform marks only its node; downstream nodes see "no value" and use defaults
- [ ] A missing or failing component file marks its nodes as errored; the rest of the graph works
- [ ] Errored nodes show their message on the Board
- [ ] Evaluation never writes into the Document
- [ ] Seam-1 tests cover input modes, edge order, cycles and error containment
