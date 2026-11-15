# 10: Sharing with Roles

**What to build:** Add the **Access** module, pure and platform-free: given the Owner, the caller's Role, link access, whether they are signed in and whether they came with an API key, it says which actions are allowed (view, edit, add people, remove people and change Roles, set link access, hand over, delete). D1 records Roles (Document, Account, view or edit, given by). A sharing dialog lets the Owner and anyone with edit add an Account by username or email at view or edit; only the Owner removes people or changes Roles. The room refuses Transactions from view-only Viewers, and when a Role is removed or lowered the Worker tells the room, which updates or closes that Account's open connections. Shared Documents appear on the Documents page. Spec: `.scratch/cloud-and-accounts/spec.md` (Authentication and access).

**Blocked by:** 07

**Status:** resolved

- [x] Access tests: a table of callers (Owner, edit, view, removed, signed out, API key) against every action
- [x] The Owner and editors can add people at view or edit; the dialog shows each person's Role and who gave it
- [x] Only the Owner can remove people or change Roles
- [x] Someone with view sees the Document evaluate and can move around it, and their edits are refused
- [x] Removing or lowering a Role takes effect at once in that person's open tab
- [x] Documents shared with me are listed on the Documents page
- [x] A Miniflare test: a removed Role closes an open connection

## Comments

- Built: `worker/access.js` (pure Access table; API keys never add/remove/hand over/delete), `worker/sharing.js` (Roles in D1, `/people` routes, `accessTo`, `/api/documents/shared`, announce to the room), `migrations/0003_roles.sql`, room `/access` plus per-connection view-only enforcement and close(4403) on removal, `app/share-dialog.js` and a share button and "shared with me" list on the Documents page. Local mode is unchanged (one Account owns everything).
- Tests: `test/access.test.js` (16-row table), `test/worker/sharing.test.js` (Miniflare: add by username/email, Owner-only removal, view refused edits, lowering and removal at once on an open socket). Not exercised by hand in a real browser: the dialog's look and the in-tab behaviour of a view-only Board (the server refuses edits with a `rejected` message; the Board does not yet disable tools for view-only people).
- Pre-existing: `test/ribbon.test.js` fails on a missing `ribbonFrame` export (unrelated).
