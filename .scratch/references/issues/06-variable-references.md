# 06: References to Variables

**What to build:** A Reference can come from a Variable: `from: { variable: "name" }`. It delivers the value the writer of that name receives, and evaluates after the writer, as readers do today. The `@` search lists Variables first, matched by name, then nodes; picking one makes the Reference. Agents make one with `connect` and `from: { variable }`. The chip shows `@name`. Spec: `.scratch/references/spec.md` (decisions 1, 5, 6, "Document", "Evaluation").

**Blocked by:** 01, 05

**Status:** ready-for-agent

- [ ] A Reference from a Variable feeds its input, and follows changes to the writer's value
- [ ] The search lists matching Variables before nodes, with `@name` (no dot)
- [ ] `connect` with `from: { variable }` over MCP makes one
- [ ] Node `--test` tests cover evaluation order and the delivered value

**Notes:** Evaluation maps a Variable Reference to an edge from its writer's `value` (core/evaluate.js `evaluationEdges`), so ordering, dirtiness and `wired` follow. `connect` accepts `from: { variable }` (reference only). `searchVariables` lists named writers whose carried kind fits, before nodes; the Board never routes Variable References, and its `@` marker selects the writer. Not verified in the browser (Browser pane denied); no kind/broken check (ticket 08).
