# 11: Link access

**What to build:** The Owner sets link access to off, view or edit. Anyone with the link may view when it is view or edit, signed out included; editing through a link needs signing in, and a signed-out visitor to an edit link is prompted to sign in. Access gained through a link ends when link access is turned off or lowered. API keys never gain access through a link. Spec: `.scratch/cloud-and-accounts/spec.md` (Authentication and access).

**Blocked by:** 10

**Status:** ready-for-agent

- [ ] Only the Owner can change link access
- [ ] A signed-out visitor can open a view or edit link and see the Document evaluate, but cannot edit
- [ ] A signed-in visitor to an edit link can edit without being added to the people list
- [ ] Turning link access off closes link visitors' connections
- [ ] An API key is refused on a Document it reaches only through link access
- [ ] Access tests cover every link case
