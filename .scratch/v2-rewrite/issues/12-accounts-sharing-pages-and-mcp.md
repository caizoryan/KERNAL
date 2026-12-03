# 12: Accounts, sharing, pages, and direct MCP server

**What to build:** Complete the multi-user web experience and AI agent surface: Better Auth session + API key authentication in unified D1 (ADR 0020), Owner/Role/link-access sharing, trash & ownership hand-over, all 4 account/management pages (`documents`, `account`, `settings`, `sign-in`) built uniformly on `@ui-sdk/web`, R2 previews & font serving, static docs reader (`/docs`), and the streamlined single-module MCP server (`server/mcp.js`) calling typed `DocumentObject` / `LibraryObject` Workers RPC and D1 directly.

**Blocked by:** 03: Automerge document engine, DocumentObject DO, and live WebSocket room, 04: Content-addressed component versions, VFS Library DO, and Trust, 05: Board, Inspector, unified Renderers, and @ui-sdk/web shell

**Status:** done

- [x] `documents`, `account`, `settings`, and `sign-in` pages use `@ui-sdk/web` components and the shared `api` client with zero imperative DOM builder drift
- [x] Sharing dialog and Worker permissions enforce Owner-only deletion/role-management/link-access, API-key restrictions (edit only, never manage), and live connection updates on role revocation
- [x] `server/mcp.js` exposes Document read/edit/undo, schema, viewer outputs/screenshots, and Library VFS tools directly over typed DO RPC without pass-through wrapper layers or headless fallbacks
- [x] Integration tests verify auth policies, API key boundaries, sharing/link-access enforcement, and MCP read/edit/screenshot round-trips

## Comments

The Worker verifies cloud sessions with Better Auth, hashes API keys, and keeps Roles and link access in D1. The management pages share the browser shell and API client. The Board opens the sharing dialog and can save a Frame preview to R2. The Documents page lists owned and shared Documents and can restore items from Trash. `/docs` serves the project manual. The MCP endpoint uses typed Durable Object RPC and the requesting Account's live viewers.

Cloud sign-in uses `BETTER_AUTH_SECRET`, optional `BASE_URL`, GitHub or Google client credentials, and `RESEND_API_KEY` plus `EMAIL_FROM` for email. Development email stays on loopback Workers with `DEV_EMAIL=1`.

Verified real Better Auth email sign-in, username setup, key restrictions, owner hand-over, Trash restore, sharing revocation, and MCP read, edit, Undo, VFS, and screenshot. Headless Chrome exercised sign-in through sign-out, the management pages, the Board sharing dialog, and an MCP PNG captured from the real viewport. OAuth and Resend depend on deployed provider credentials.
