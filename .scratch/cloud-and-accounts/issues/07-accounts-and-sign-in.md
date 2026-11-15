# 07: Accounts and sign-in

**What to build:** Cloud mode: Better Auth in the Worker with D1. People sign in with an emailed link, GitHub or Google (no passwords) and choose a username at sign-up: lowercase letters, digits and `-`, permanent, never `core`. D1 holds Documents (id, Owner, name, dates). The Worker authenticates every request and websocket upgrade and forwards the Account to the Document's room; authors become Accounts, each Viewer is an Account plus a client, and the Board shows usernames for recent edits. The Documents page shows the Documents I own. Local mode keeps working with no authentication, as one configured Account. Spec: `.scratch/cloud-and-accounts/spec.md` (Authentication and access); ADR 0020.

**Blocked by:** 03

**Status:** ready-for-agent

- [ ] Signing up by emailed link, GitHub and Google each create an Account with a chosen username; invalid usernames and `core` are refused
- [ ] Signed out, the Documents page and Documents are not reachable (until ticket 11 opens links)
- [ ] Documents created are owned by the signed-in Account and listed on their Documents page
- [ ] The Board shows the username of whoever made recent edits
- [ ] Local mode needs no sign-in
- [ ] A Miniflare test: a session reaches a Document's room as its Account; no session is refused
