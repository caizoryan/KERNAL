# 11: Link access

**What to build:** The Owner sets link access to off, view or edit. Anyone with the link may view when it is view or edit, signed out included; editing through a link needs signing in, and a signed-out visitor to an edit link is prompted to sign in. Access gained through a link ends when link access is turned off or lowered. API keys never gain access through a link. Spec: `.scratch/cloud-and-accounts/spec.md` (Authentication and access).

**Blocked by:** 10

**Status:** resolved

- [x] Only the Owner can change link access
- [x] A signed-out visitor can open a view or edit link and see the Document evaluate, but cannot edit
- [x] A signed-in visitor to an edit link can edit without being added to the people list
- [x] Turning link access off closes link visitors' connections
- [x] An API key is refused on a Document it reaches only through link access
- [x] Access tests cover every link case

## Comments

Built on ticket 10. `documents.link` (migration `0005_link_access.sql`, off by default); `accessTo` takes a null Account (signed out) and an `apiKey` option, and passes the link to Access. `PUT /api/documents/<id>/link` is Owner-only and tells the Document's object, which now keeps the caller's facts (owner, own Role, signed in) per connection and asks Access again whenever a Role or the link changes: a connection that may no longer view is closed, one that may no longer edit stops. `GET /api/documents/<id>/access` (open to signed-out link visitors) feeds a banner on the Board ("Sign in to edit" for an edit link while signed out). The agent tools call `accessTo` with `apiKey: true`, so an agent is refused a Document it reaches only by link; ticket 13 should do the same for real API keys. People list now needs addPeople (a link editor cannot see it). Tests: test/worker/link-access.test.js, plus the existing Access table. Not browser-checked: the share dialog's link select and the banner.
