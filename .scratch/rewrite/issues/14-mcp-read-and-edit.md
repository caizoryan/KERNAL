# 14: MCP: read and edit

**What to build:** An agent connects through an MCP server built into the server process. It can read a Document, its log, a viewer's view state and the component list, and edit with apply-transaction and undo. A user watching the Board sees agent edits land live.

**Blocked by:** 02 (Transactions you can trust: atomicity, undo, redo); 03 (Durable storage and many Documents)

**Status:** ready-for-agent

- [ ] MCP tools: get document, get log, get view state, list components (schemas, inputs, outputs), apply transaction, undo; each takes a Document name
- [ ] Agent transactions are authored as the agent and broadcast to every viewer
- [ ] With a browser open, an agent's edit appears on the Board without reload
