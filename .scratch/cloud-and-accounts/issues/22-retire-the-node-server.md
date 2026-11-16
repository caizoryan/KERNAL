# 22: Retire the Node server

**What to build:** With everything served by the Worker, delete the Node server, its document service adapter, Playwright and `ws`, and `npm start` runs `wrangler dev`. Update the docs: `docs/principles.md` (Node, Playwright, components on disk, "a local … tool"), `docs/mcp.md` (headless fallback, file tools), and ADR 0002's mention of the headless client. Spec: `.scratch/cloud-and-accounts/spec.md` (Further Notes).

**Blocked by:** 21, 03, 04

**Status:** resolved

- [x] No Node server code, Playwright or `ws` remain; `npm start` runs `wrangler dev`
- [x] `npm test` passes
- [x] `docs/principles.md`, `docs/mcp.md` and ADR 0002 describe the new setup
- [x] The app works end to end locally (checked with `npm start`); the cloud runs the same Worker, not re-deployed here
