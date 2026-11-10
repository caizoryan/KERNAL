# 01: Keep the profiling harness

**What to build:** The harness that produced the perf audit's numbers lives in a temporary session directory and will be lost: `/private/tmp/claude-501/-Users-aaryan--claude-spares-spare-wUFFPw/24616d08-052b-4cf4-96e7-0059b7f51935/scratchpad/profiling/` (still present on 2026-11-09: `profile.mjs`, `profile2.mjs`, `analyze.mjs`, `table.mjs`, `callers.mjs`, `bench-server.mjs`). Move the scripts into the repo under `scripts/profiling/`, leaving behind logs, raw CPU profiles, pid files and the copied documents. Make it runnable with one command against a copy of `documents/`, and record a baseline so every later ticket has a before and after. Spec: `.scratch/overhaul/spec.md` (Phase 0). Method: `.scratch/perf-audit/appendix/profiling-results.md`.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [x] The scripts are in `scripts/profiling/`, with a short README: what it measures, how to run it, what it needs (Playwright, a real GPU)
- [x] It never writes to `documents/`; it works on a copy
- [x] One run prints, per document, the per-mouse-move cost (median / p95 / max) for node drag, Inspector scrub and pan, and the Solid computation count per drag move
- [x] A baseline run on this machine is saved as `.scratch/overhaul/baseline.md`, for `wg-chain` and `wg-third-doorway` at least
- [ ] If the temporary directory is gone by the time this is picked up, say so here and rebuild the node-drag and pan measurements from the method in the appendix

## Comments

2026-11-09: Temp directory was still present. Scripts copied to `scripts/profiling/` (`profile.mjs`, `profile2.mjs`, `analyze.mjs`, `table.mjs`, `callers.mjs`, `bench-server.mjs`) with hardcoded paths replaced by env/CLI options; added `run.mjs` (one-command runner), `summary.mjs` (headline table), `README.md`, and `npm run profile`. `run.mjs` copies only the chosen Documents to a temp dir, starts the server from `--repo` on `--port` (default 4290), so ticket 07 can run it against the live checkout with plain `npm run profile`. Default is a clean pass (profiler off); `--cpuprofile` keeps profiles.
Baseline in `.scratch/overhaul/baseline.md` (wg-chain, wg-third-doorway, wilson-prism-glass-blend), taken from a detached worktree of HEAD `4df47fd` with a `node_modules` symlink, since removed. Not committed.
