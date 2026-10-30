# 06: References to Variables

**What to build:** A Reference can come from a Variable: `from: { variable: "name" }`. It delivers the value the writer of that name receives, and evaluates after the writer, as readers do today. The `@` search lists Variables first, matched by name, then nodes; picking one makes the Reference. Agents make one with `connect` and `from: { variable }`. The chip shows `@name`. Spec: `.scratch/references/spec.md` (decisions 1, 5, 6, "Document", "Evaluation").

**Blocked by:** 01, 05

**Status:** ready-for-agent

- [ ] A Reference from a Variable feeds its input, and follows changes to the writer's value
- [ ] The search lists matching Variables before nodes, with `@name` (no dot)
- [ ] `connect` with `from: { variable }` over MCP makes one
- [ ] Node `--test` tests cover evaluation order and the delivered value
