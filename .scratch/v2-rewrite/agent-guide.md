# Agent guide for v2 rewrite tickets

Read this before starting any ticket in `.scratch/v2-rewrite/issues/`. It is the shared bar every ticket is reviewed against.

## Hard rules

- Work only in the worktree you were given. Never edit `/Users/aaryan/Downloads/projects/local-publisher` (the v1 main checkout); read it as reference only.
- Do not commit, push, or deploy. Never run `npm run deploy` or `wrangler deploy`, never touch remote D1/R2.
- Run only the test files you touch (`node --test test/<area>/<file>.test.js`). Worker tests that start `wrangler dev` are slow; run them only when your ticket changes the Worker. If one fails with `spawn EBADF`, the assets directory watches too many folders: tighten `.assetsignore`, don't add worktrees inside the repo.
- If `wrangler dev` port 4173 is taken, use another port. Kill any server you start.

## Research before coding (do this, briefly)

1. The ticket, then the `docs/v2-plan.md` sections it touches, then `.scratch/v2-rewrite/spec.md` "Implementation Decisions" for your layer.
2. `GLOSSARY.md`: use its terms in names, comments and tests (Document, Transaction, Wire, Expression, Container, Frame, Handle, Viewer, Library, Trust...).
3. The ADRs in `docs/adr/` your ticket depends on (grep for the topic). The ADR is the decision; v2-plan overrides an ADR only where it says so.
4. The v1 implementation in `/Users/aaryan/Downloads/projects/local-publisher/` (`core/`, `worker/`, `room/`, `library/`, `app/`, `agent/`, `components/`, `test/`). Port the *logic and edge cases* it learned, not its structure. v1 tests are a good source of cases.
5. `docs/autopsy-findings.md` lists what went wrong in v1. Don't reintroduce any of it: no Variables, no Ties, no `@`/`#` standalone edges, no `pinned` layer, no 8-level view ladder, no Snapshot+Log double-apply, no `DocumentIndex`/`AccountSync` DOs, no `acorn` in the Worker, no fake-URL DO forwarding, no bare component names, no legacy fallbacks or migrations.
6. Read what earlier tickets built (`engine/`, `server/`, `sdk/`, `app/`) and their `## Comments` in the ticket files. Reuse their APIs; don't build a parallel version. If an earlier API is wrong for your need, change it properly and fix its callers and tests.

## Architecture (strict, one-directional)

```
components/ → sdk/ + @ui-sdk/web     (no cross-component imports)
app/        → @ui-sdk/web + sdk/ + engine/
server/     → engine/
engine/     → nothing (pure JS, no DOM, no platform APIs, no dependencies)
```

Zero build step (ADR 0004): plain ES modules the browser runs as written, via the import map in `index.html` (`@lp/engine/`, `@lp/sdk/`, `@ui-sdk/web`, `solid-js`). Solid via `h()`, never JSX. UI controls come from `@ui-sdk/web` custom elements (`vendor/ui-sdk/web/*.js`); don't hand-roll dialogs, menus, popovers, sliders, comboboxes, toasts or Escape stacks that it already has.

## Code style (match v1's voice)

- Tabs for indentation, double quotes, semicolons, ES modules, named exports.
- Solid `h()`: a bare `h(...)` is lazy and its parent's insert disposes the effects it owns when it re-runs. Build the root of every `For`/`Show`/component body with `el(...)` from `app/ui/el.js` (`h(...)()`); pass reactive values as `() =>` props/children.
- Each file starts with a 1–3 line comment saying what it is and who uses it. Functions with non-obvious contracts get a short comment saying *what* and *why* in domain terms, not a narration of the code. No commented-out code, no TODO litter.
- Small deep modules: a narrow public interface hiding real work. Prefer one function that does the job over a class hierarchy or options-bag framework.
- One way to do each thing. Before adding a helper, grep for an existing one.
- Data is plain JSON-shaped objects. Documents are immutable values that share structure (ADR 0013); never mutate an input.
- Errors: one broken node never breaks the graph (principle 8). Validate at boundaries (Transactions from clients, HTTP/MCP input), trust internal calls.
- No speculative features, flags or abstractions for later tickets. Leave the hook the plan names, nothing more.
- Keep LOC lean. The v2 target is ~half of v1. If a file passes ~400 lines, check it isn't doing two jobs.

## Tests

- `node:test` + `node:assert/strict`, in `test/<layer>/<area>.test.js`. Shared helpers in `test/support/`.
- Test at public seams (a module's exported interface, the Worker's HTTP/WebSocket API, MCP tools), not internals. Expected values come from worked examples or the spec, never recomputed the way the code computes them.
- Deep-freeze input Documents in engine tests (`test/support/deep-freeze.js`).
- Cover each acceptance criterion with at least one test, plus the edge cases v1 tests caught. Aim for few, meaningful tests over many shallow ones.
- UI tickets: also check in a real browser where possible (start `wrangler dev`, load the page, confirm no console errors). If you can't, say so.

## Before you report

Self-review your diff (`git diff`, `git status`) against this checklist:

- [ ] Every acceptance criterion met and tested, or explicitly reported as not met with the reason
- [ ] Layering respected; no imports upward or across components
- [ ] No v1 concepts the plan dropped; no dead code, debug logs, or unused exports
- [ ] Names match GLOSSARY.md; file header comments present
- [ ] Touched tests pass; no unrelated files changed

Then update the ticket file: tick the boxes you met, set `**Status:** done` only if all are met, and append a `## Comments` note (what was built, public API others will use, anything left). Report back in under 250 words.
