# 12: Accounts, sharing, pages, and direct MCP server

**What to build:** Complete the multi-user web experience and AI agent surface: Better Auth session + API key authentication in unified D1 (ADR 0020), Owner/Role/link-access sharing, trash & ownership hand-over, all 4 account/management pages (`documents`, `account`, `settings`, `sign-in`) built uniformly on `@ui-sdk/web`, R2 previews & font serving, static docs reader (`/docs`), and the streamlined single-module MCP server (`server/mcp.js`) calling typed `DocumentObject` / `LibraryObject` Workers RPC and D1 directly.

**Blocked by:** 03: Automerge document engine, DocumentObject DO, and live WebSocket room, 04: Content-addressed component versions, VFS Library DO, and Trust, 05: Board, Inspector, unified Renderers, and @ui-sdk/web shell

**Status:** ready-for-agent

- [ ] `documents`, `account`, `settings`, and `sign-in` pages use `@ui-sdk/web` components and the shared `api` client with zero imperative DOM builder drift
- [ ] Sharing dialog and Worker permissions enforce Owner-only deletion/role-management/link-access, API-key restrictions (edit only, never manage), and live connection updates on role revocation
- [ ] `server/mcp.js` exposes Document read/edit/undo, schema, viewer outputs/screenshots, and Library VFS tools directly over typed DO RPC without pass-through wrapper layers or headless fallbacks
- [ ] Integration tests verify auth policies, API key boundaries, sharing/link-access enforcement, and MCP read/edit/screenshot round-trips
