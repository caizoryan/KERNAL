# 07: Accounts and sign-in

**What to build:** Cloud mode: Better Auth in the Worker with D1. People sign in with an emailed link, GitHub or Google (no passwords) and choose a username at sign-up: lowercase letters, digits and `-`, permanent, never `core`. D1 holds Documents (id, Owner, name, dates). The Worker authenticates every request and websocket upgrade and forwards the Account to the Document's room; authors become Accounts, each Viewer is an Account plus a client, and the Board shows usernames for recent edits. The Documents page shows the Documents I own. Local mode keeps working with no authentication, as one configured Account. Spec: `.scratch/cloud-and-accounts/spec.md` (Authentication and access); ADR 0020.

**Blocked by:** 03

**Status:** resolved

- [x] Signing up by emailed link, GitHub and Google each create an Account with a chosen username; invalid usernames and `core` are refused
- [x] Signed out, the Documents page and Documents are not reachable (until ticket 11 opens links)
- [x] Documents created are owned by the signed-in Account and listed on their Documents page
- [x] The Board shows the username of whoever made recent edits
- [x] Local mode needs no sign-in
- [x] A Miniflare test: a session reaches a Document's room as its Account; no session is refused

## Comments

- Built test-first. `test/accounts.test.js` (username rules, session to Account) and `test/worker/accounts.test.js` (the whole Worker in cloud mode under wrangler's test harness, with a local D1 and real sessions) cover: signed out refused (pages redirect to `/sign-in`, APIs 401, websocket refused); signed in without a username refused (403) until one is chosen; usernames `[a-z0-9-]{1,39}`, never `core`, permanent (a second choice is 409, Better Auth's `update-user` cannot rewrite it, two people cannot share one); Documents owned by and listed for their Account (someone else's id answers 404 for the Board, rename, preview, reload and websocket); a session reaches the room as its Account and a stranger does not; every Transaction, undo and redo on a connection is authored by the username whatever the tab claimed (so Log entries carry usernames); local mode needs no sign-in and is one configured Account (`LOCAL_USERNAME`, default `me`). Better Auth itself is not tested, but the tests do sign in through its real emailed-link flow.
- One config value, `MODE` (`"local"` default in `wrangler.jsonc`, or `"cloud"`), selects the mode. Local keeps the `DocumentIndex` Durable Object and no checks; cloud uses D1. The seam is `worker/document-store.js` (`create(id, owner, name)`, `list(owner)`, `owns(id, owner)`, `rename`, `touch`). Documents in D1: `migrations/0002_documents.sql` (id, owner, name, created, updated; link access, roles and deleted-at are for later tickets). Better Auth's tables are `migrations/0001_auth.sql`, printed by `node scripts/auth-schema.mjs` (rerun it after changing `worker/auth.js` options). Beware: Better Auth's `user` table is the Account; its `account` table is a provider link.
- Better Auth pinned at 1.7.25 (current). It runs in the Worker with `database: env.DB` (D1 supported natively) and needs the `nodejs_compat` flag, now in `wrangler.jsonc`. `/mcp` is imported on first use in `worker/index.js`: bundled at the top level next to Better Auth, zod initialises too late for the MCP SDK and the Worker fails to start.
- The username is chosen after the first sign-in, on `/sign-in` (the same step for the emailed link, GitHub and Google), by `POST /api/account/username`; until then the person is signed in but is no Account.
- The Worker identifies the caller (`worker/identity.js`) before any Documents page, `/new`, `/d/<id>`, `/ws`, `/mcp` or `/api/documents*` request, and forwards the websocket to the Document's object with `x-account-username` (client-sent copies are dropped). Local mode sends no header and the tab's own author stands, as before. Static files, fonts, `/api/components` and `/sign-in` are public.
- Cloud `/mcp` currently needs a session cookie and tools reach only the caller's Documents; ticket 13 replaces that with API keys. In the cloud, agent edits are authored as the Account's username too (no separate agent name) until then.
- The Board: `app/author-label.js` names an author (usernames shown as they are; "you" and "other tab" still for `tab-…` authors in local mode); `app/channel.js` takes the username so an entry by it counts as this person's own for selection handling (this also holds for their other tabs).

**Local sign-in (no secrets needed):** `npm run worker:cloud` (cloud mode on `http://localhost:8787`, state in `.local-state-cloud`, `DEV_EMAIL=1`). Open `/`, enter any email, press "Email me a link": no email is sent; the page shows "Sign in with this link" (also in the Worker's log and at `/api/dev/last-link?email=`). Then pick a username. `npm run worker` is local mode, no sign-in.

**Secrets and vars the user must create for the deployed Worker (ticket 08):**
- `BETTER_AUTH_SECRET` (secret): any long random string.
- `RESEND_API_KEY` (secret) and `EMAIL_FROM` (var, e.g. `Name <login@your-domain>`; the domain verified in Resend): sends the emailed link. Resend is my choice; swap `worker/email.js` for another provider if you prefer.
- `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` (secrets): a GitHub OAuth app whose callback is `<BASE_URL>/api/auth/callback/github`. The button appears only when both are set.
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (secrets): a Google OAuth client with redirect URI `<BASE_URL>/api/auth/callback/google`.
- `BASE_URL` (var): the public origin, e.g. `https://publisher.example.com`. Also: `MODE` = `cloud`; never set `DEV_EMAIL`; create the D1 database, put its id in `wrangler.jsonc` and run `wrangler d1 migrations apply DB --remote`.

**Not verified:** GitHub and Google sign-in (no credentials; standard Better Auth provider config), a real emailed link, and anything in a browser: the `/sign-in` page (methods, "link sent", username step, error text), the signed-in name and "sign out" on the Documents page, the Board's recent-edits list showing usernames in cloud mode, and the Board working end to end when the server authors edits as the username (undo, selection after another person's delete). `npm run worker:cloud` was started and driven with curl (emailed link, username, create and list a Document) and stopped.
