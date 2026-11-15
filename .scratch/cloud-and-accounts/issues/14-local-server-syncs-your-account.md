# 14: The Local server syncs your Account

**What to build:** Local mode is configured with the cloud's address and one of the person's API keys. It keeps an offline copy of every Document the Account owns and every Document shared with it that it has opened, syncing each with the cloud whenever it can reach it. Documents created offline reach the cloud on reconnect. When the cloud refuses a copy's changes (the Account lost edit, or the Document was deleted), the Local server saves its copy as a new Document the Account owns, rebuilds the original from the cloud, and tells the person. Sharing and link access cannot be changed from the Local server. Spec: `.scratch/cloud-and-accounts/spec.md` (The Document room); ADR 0022.

**Blocked by:** 06, 13

**Status:** ready-for-agent

- [ ] A fresh Local server pulls down all the Account's Documents
- [ ] Edits made offline, on both sides, merge on reconnect
- [ ] A Document created offline appears in the cloud on reconnect
- [ ] Losing edit while offline: the offline edits are saved as a new Document owned by the Account, the original matches the cloud, and the person is told
- [ ] A shared Document is synced once opened, and dropped when access is removed
- [ ] The Local MCP endpoint needs no key
- [ ] A Miniflare test: a Local Worker and a cloud Worker sync through an API key
