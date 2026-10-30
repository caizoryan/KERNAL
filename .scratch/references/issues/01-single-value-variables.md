# 01: Single-value Variables

**What to build:** A Variable carries one value. `create-variable` takes a single input, `value`, and `read-variable` outputs a single `value`; both keep `name`. The two saved Documents that use Variables (`wilson-lockup-landscape`, `wilson-two-branch2`) are converted so they evaluate and render exactly as before: each edge into a writer now lands on `value`, and each reader's outgoing edges leave from `value`. Spec: `.scratch/references/spec.md` (decision 5, "Variables").

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] A writer with one edge into `value` passes that value to every reader of the same name
- [ ] A reader's `value` output feeds downstream nodes as before
- [ ] Both converted Documents evaluate to the same outputs as before the change (compare before/after in a test or by script)
- [ ] Node `--test` tests cover the writer/reader pair and the conversion
