# 01: Worktree scaffold, zero-build vendors, and Worker bindings

**What to build:** Set up the clean v2 repository layout on the `rewrite` worktree so every browser page and Worker test runs with zero build step (ADR 0004), vendored `@ui-sdk/web` (`browser/` autoloader, component chunks, and `web.css`), vendored Solid and ProseMirror modules, unified D1 migrations (`user`, `session`, `account`, `verification`, `documents`, `roles`, `trust`, `api_keys`), R2 bucket binding, and the two Durable Object bindings (`DocumentObject` and `LibraryObject`). Verify that the Worker boots locally under `wrangler dev` with D1 migrated and serves a minimal shell page loading `@ui-sdk/web` and Solid via import map.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Prebuilt zero-build `@ui-sdk/web` browser bundle (`web.js`, `web.css`, chunks) is vendored alongside Solid and ProseMirror modules with an import map exposing `@lp/sdk/*`, `@lp/engine/*`, and `@ui-sdk/web`
- [ ] Unified D1 schema migration applies cleanly in local mode (`wrangler dev`) and defines accounts, sessions, API keys, documents, roles, and trust without any `DocumentIndex` or `AccountSync` DO bindings
- [ ] Legacy dead directories (`documents/`, pre-rewrite `room/`, `worker/`, `core/`, `app/`) are cleared from the active `rewrite` layout while `fonts/`, `docs/`, and `.scratch/v2-rewrite/` remain intact
- [ ] `npm start` boots the Worker cleanly and serves an HTML shell that renders a `@ui-sdk/web` custom element and Solid `h()` mount without console or MIME errors
