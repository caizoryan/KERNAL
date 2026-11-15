# 04: Agent tools and MCP in the Worker, no headless

**What to build:** Serve the MCP endpoint from the Worker, over the agent tools, with Documents addressed by id. Outputs and screenshots are asked of a connected browser tab only: with none connected, the tool answers "no viewer connected". There is no headless fallback in the Worker. Spec: `.scratch/cloud-and-accounts/spec.md` (Agents and MCP); ADR 0014.

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] An agent connected to the Worker's MCP endpoint can list, read and edit Documents, and its edits appear live in an open tab
- [ ] Reading outputs and taking a screenshot work while a tab has the Document open
- [ ] With no tab open, those tools answer "no viewer connected" instead of launching a browser
- [ ] Reload components works through the Worker
- [ ] The agent tools tests run over a Document room and pass
