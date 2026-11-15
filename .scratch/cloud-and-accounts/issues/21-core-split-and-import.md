# 21: Core/aaryan split and import of today's Documents

**What to build:** Draft which of today's components are Core (general building blocks) and which belong to the existing user as `aaryan/…` (project-specific ones such as the `wg-*` components, `swirl`, `ribbon`, `kaleidoscope`), and have the person review it. Then a one-off import reads today's `documents/` folders, renames each node's component, records the Component versions it uses, and creates each as a Document owned by the person's Account, its current state as its first change; old Logs are not carried over and the person is told undo history starts empty. `aaryan/` components land in the person's Library. Spec: `.scratch/cloud-and-accounts/spec.md` (Migration).

**Blocked by:** 17, 14

**Status:** ready-for-agent

- [ ] A proposed split is written down and approved by the person before the import runs
- [ ] Every Document in `documents/` is imported and evaluates as it did under the Node server (compared by screenshot)
- [ ] `aaryan/` components are in the person's Library; Core ones are not duplicated there
- [ ] Imported Documents reach the cloud through the Local server
