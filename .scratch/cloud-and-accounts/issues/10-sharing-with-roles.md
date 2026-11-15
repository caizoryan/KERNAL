# 10: Sharing with Roles

**What to build:** Add the **Access** module, pure and platform-free: given the Owner, the caller's Role, link access, whether they are signed in and whether they came with an API key, it says which actions are allowed (view, edit, add people, remove people and change Roles, set link access, hand over, delete). D1 records Roles (Document, Account, view or edit, given by). A sharing dialog lets the Owner and anyone with edit add an Account by username or email at view or edit; only the Owner removes people or changes Roles. The room refuses Transactions from view-only Viewers, and when a Role is removed or lowered the Worker tells the room, which updates or closes that Account's open connections. Shared Documents appear on the Documents page. Spec: `.scratch/cloud-and-accounts/spec.md` (Authentication and access).

**Blocked by:** 07

**Status:** ready-for-agent

- [ ] Access tests: a table of callers (Owner, edit, view, removed, signed out, API key) against every action
- [ ] The Owner and editors can add people at view or edit; the dialog shows each person's Role and who gave it
- [ ] Only the Owner can remove people or change Roles
- [ ] Someone with view sees the Document evaluate and can move around it, and their edits are refused
- [ ] Removing or lowering a Role takes effect at once in that person's open tab
- [ ] Documents shared with me are listed on the Documents page
- [ ] A Miniflare test: a removed Role closes an open connection
