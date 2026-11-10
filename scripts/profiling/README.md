# Profiling harness

Measures editing cost in the real app: Chrome (Playwright, real GPU) drives a Board with real mouse events while instrumented copies of `core/evaluate.js` and `vendor/solid/solid.js` are served through `page.route` (repo files are never modified).

One run prints, per Document, the per-mouse-move cost (median / p95 / max ms, "event to next task") for node drag, Inspector number scrub and background pan, plus Solid computations re-run per move.

## Run

```
npm run profile                                   # wg-chain and wg-third-doorway, this checkout
npm run profile -- wg-chain wilson-prism-glass-blend
npm run profile -- --repo /path/to/other/checkout --port 4291 --out /tmp/out
NODE_VIEWS=1 npm run profile -- wg-third-doorway  # separate dev-counter pass, not headline timings
```

`run.mjs` copies the chosen Documents from `documents/` (or `--documents <dir>`) to a temp dir, starts `server/main.js` from `--repo` on `--port` (default 4290) with `DOCUMENTS_DIR` pointing at the copy, runs `profile2.mjs`, prints the table, and stops the server. `documents/` is never written. `--cpuprofile` also keeps `.cpuprofile` files (the profiler inflates timings; default is off). A detached worktree of an old commit needs a `node_modules` symlink to this checkout's.

Needs: `npm install` (Playwright, ws), Google Chrome installed (`channel: "chrome"`), and a real GPU (the first lines of the log report the WebGL renderer). A run takes about 30 s per large Document. Stop other things first; numbers are for a fast machine, so compare ratios and before/after, not absolutes.

## Scripts

- `run.mjs`: the one-command entry point above. `summary.mjs`: the headline table from a results JSON.
- `profile2.mjs`: the driver (`profile.mjs` is the same without the Solid counters). Env: `REPO`, `PORT`, `DOCS_COPY` (required), `OUTDIR`, `TAG`, `NOPROF=1` (clean timing pass), `TARGETS` (JSON doc -> node id), `HEADED`.
- `table.mjs <results.json>`: every interaction (frames, eval ticks, onResults, ws traffic, Solid counts). `analyze.mjs <file.cpuprofile>` and `callers.mjs`: attribution from a profiled run (`--cpuprofile`).
- `bench-server.mjs`: server-side Document service timings on a scratch copy (`BENCH_DOCS=<dir> PORT=<n> node bench-server.mjs <doc>...`).

`NODE_VIEWS=1` additionally instruments the Board's node class/style bindings, recording per-id counts in each interaction's `nodeViewsDuringMoves`. Ordinary runs leave the Board unpatched; keep the counter pass separate from headline timings. A 50-step title drag should record only the target node (50 class and 50 style updates). This checks DOM bindings, not every intermediate memo.

The results also include `eventToNextTaskMs.pointerup` (local release/commit) and `eventToNextTaskMs["transaction-echo"]` (incoming transaction handling through the next task). Each drag has only one release/echo sample, so these are observations, not distributions; RTT is recorded separately under `ws.transactionRttMs`.

Method and caveats: `.scratch/perf-audit/appendix/profiling-results.md`.
