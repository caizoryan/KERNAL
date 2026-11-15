# 17: The Library: Drafts, file commands, reload makes versions

**What to build:** Add the **Library** module, platform-free, wrapped by a Durable Object per Account. Each component in a Library has a Draft (its files as they are now) and the versions the Account knows. Agents and people use list, find, read, write, make folder, copy, move and remove over `owner/name/…` paths; earlier versions are read-only and Drafts writable. Every Library includes Core. Reloading components for a Document turns each changed Draft of a component it uses into one new version and updates the Document to it; adding a component from the Library to a Document does the same for that one. A person can download a component folder. Spec: `.scratch/cloud-and-accounts/spec.md` (Components, Libraries and versions); ADRs 0017, 0019.

**Blocked by:** 16, 04

**Status:** ready-for-agent

- [ ] Library tests: each file command over Drafts; versions are read-only
- [ ] Library tests: several writes then a reload make exactly one version; an unchanged Draft makes none
- [ ] The agent tools and MCP offer the file commands and reload components for a Document
- [ ] An agent writes a new component, reloads, and the person sees it on their Board
- [ ] A new Account's Library lists Core
- [ ] Downloading a component folder gives its Draft's files
