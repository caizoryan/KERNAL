# 15: MCP: see results

**What to build:** An agent can see evaluated results: a node's outputs or error, and screenshots of a viewer's view or a single Frame. Requests go to the user's open browser client first; if none is connected the server launches a headless Playwright client running the same app. An agent can also tell clients to reload components after writing a component file to disk.

**Blocked by:** 14 (MCP: read and edit); 06 (Marks and renderers)

**Status:** ready-for-agent

- [ ] MCP tools: get outputs (node), screenshot (view or Frame), reload components
- [ ] With a browser open, outputs and screenshots come from it
- [ ] With no browser open, the server launches a headless client and answers from it
- [ ] An agent writes a new component file, calls reload components, and can then add that component via a transaction
