# 13: API keys and the cloud MCP endpoint

**What to build:** People create and revoke API keys in their account settings (Better Auth's API keys). A key acts as its Account to create Documents, read and edit at the Account's Role on each, and work in the Library, but never to manage: no adding or removing people, link access, Trust, keys, handing over or deleting. The cloud MCP endpoint requires a key; agents' outputs and screenshots come only from tabs signed in as the key's Account. Spec: `.scratch/cloud-and-accounts/spec.md` (Authentication and access; Agents and MCP); ADR 0020.

**Blocked by:** 04, 10

**Status:** ready-for-agent

- [ ] Account settings list, create and revoke API keys
- [ ] An agent with a key can create a Document and edit any Document its Account can edit
- [ ] Every managing action is refused for a key (Access tests and a Miniflare test)
- [ ] The cloud MCP endpoint refuses requests without a valid key
- [ ] An agent never gets outputs or screenshots from another Account's tab, and gets "no viewer connected" instead
