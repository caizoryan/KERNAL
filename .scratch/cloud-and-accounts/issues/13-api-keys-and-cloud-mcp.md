# 13: API keys and the cloud MCP endpoint

**What to build:** People create and revoke API keys in their account settings (Better Auth's API keys). A key acts as its Account to create Documents, read and edit at the Account's Role on each, and work in the Library, but never to manage: no adding or removing people, link access, Trust, keys, handing over or deleting. The cloud MCP endpoint requires a key; agents' outputs and screenshots come only from tabs signed in as the key's Account. Spec: `.scratch/cloud-and-accounts/spec.md` (Authentication and access; Agents and MCP); ADR 0020.

**Blocked by:** 04, 10

**Status:** resolved

- [x] Account settings list, create and revoke API keys
- [x] An agent with a key can create a Document and edit any Document its Account can edit
- [x] Every managing action is refused for a key (Access tests and a Miniflare test)
- [x] The cloud MCP endpoint refuses requests without a valid key
- [x] An agent never gets outputs or screenshots from another Account's tab, and gets "no viewer connected" instead

## Comments

**Built (ticket 13).**

- **Key format:** `lpk_` followed by 43 URL-safe base64 characters (256 random bits). Shown once, when made.
- **Auth header:** `Authorization: Bearer lpk_...` on any request to the cloud Worker (HTTP and MCP). A key that is unknown or revoked is a 401, never a quiet fall-back to a cookie. `GET /api/account` with a key answers `{ id, username, mode: "cloud", apiKey: true }`, which ticket 14 can use to check a key.
- **Storage:** D1 table `api_keys` (migration `migrations/0006_api_keys.sql`): only the SHA-256 hash (hex) and an 8-character prefix for the list. Revoking deletes the row. Better Auth 1.7.25 ships its API-key plugin as a separate package (`@better-auth/api-key`) that is not a dependency, so the table, hashing and lookup are in `worker/api-keys.js` instead.
- **Routes (signed in with a browser only; a key gets 403):** `GET /api/keys`, `POST /api/keys {name}` (201 with `key` once; at most 20 per Account), `DELETE /api/keys/<id>`.
- **UI:** `/account` (`app/account.html`, `app/account.js`), reached by clicking your username on the Documents page. Lists, creates and revokes keys, showing a new key once.
- **Identity:** `worker/identity.js` returns the key's Account as `{ id, username, apiKey: true }`; `accessTo` passes that to Access, so every managing action is refused (add people, change or remove Roles, keys). There are no link-access, Trust or delete routes yet; when they land they must use `accessTo`'s `can` as the sharing routes do, and then keys are refused for free.
- **MCP:** in cloud `/mcp` takes only a key (a session cookie or no credentials is 401). New tool `create_document { name? }` (offered where the host provides it: the Worker). For ticket 14: the sync socket (`/sync`) is still refused in cloud; it should authenticate with the same header via `identify` and treat the caller as an API key.
- **Tabs:** the Document object records each tab's Account; outputs, screenshots and `list_viewers` for a key come only from tabs signed in as that Account, otherwise "no viewer connected". (`reload_components` still asks every tab on the Document, which reads nothing.)
- **Tests:** `test/worker/api-keys.test.js` (7 Miniflare tests); Access's key rows were already in `test/access.test.js`.
