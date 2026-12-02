# 08: Unified Subgraph evaluation and Functions (ready for conditionals and loops)

**What to build:** Wire `CompiledGraph` subgraphs and recursive `evaluateGraph` into `core/create-function`, `core/apply-function`, and `core/return` so Functions compile once per topology change, invoke cleanly across multiple call sites with distinct arguments, and cross Handles through function calls into Frames (ADR 0034). Keep the `CompiledGraph` / `evaluateGraph` seam general enough to host future `if` conditionals and `for` loops without modifying core evaluation.

**Blocked by:** 02: Engine tracer bullet — operations, 2-kind edges, expressions, and compiled evaluator, 06: Unified Visual Handles and Value Handles (editOutput), 07: Component SDK core and 10 anchor components

**Status:** ready-for-agent

- [ ] Defining a Function (`create-function` / `return`) pre-compiles a reusable `CompiledGraph` subgraph without constructing synthetic Documents at evaluation time
- [ ] Calling a Function via `apply-function` evaluates multiple instances independently with distinct arguments and isolates errors per call site
- [ ] Handles leave function calls cleanly per ADR 0034: each call mounts at its own evaluated Placement in a Frame, and dragging any copy edits the shared body node
- [ ] Dynamic `apply-function` ports display properly on the Board and Inspector, and pure tests verify nested function calls and Handle crossing
