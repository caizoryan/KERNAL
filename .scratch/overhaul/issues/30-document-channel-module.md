# 30: A Document channel module on the server

Status: ready-for-agent

**Phase:** 4 (architecture candidate 5). **Effort:** M.

## What to build

All websocket dispatch is inline in `server/main.js` (subscribe, response, transaction, undo, redo, view, snapshot, close), with module-global `channels` and `broadcast`. `main.js` calls `listen` when imported, so no test can load it.

Create `server/document-channel.js`: `createDocumentChannel({ documents, views, results })` returning `{ connect(socket), broadcast(name, entry) }`. `socket` is anything with `send` and `on("message"|"close")`. `main.js` keeps HTTP, static, MCP and `listen`, and passes `channel.broadcast` to the agent tools. The message protocol is unchanged.

## Acceptance

- [ ] `main.js` contains no message dispatch.
- [ ] `test/document-channel.test.js` uses fake sockets and a real document service on a temp dir to cover:
  - subscribe sends the Document, a recent Log slice and the view;
  - viewport handling, including that headless is ignored;
  - a transaction is broadcast to every subscriber of that Document only;
  - undo and redo by author;
  - a rename moves views;
  - a rejection carries the transaction id;
  - a message before subscribe is rejected;
  - close detaches from the channel and results;
  - re-subscribing to another Document moves the socket.
- [ ] `npm run test:board` (two real tabs) passes unchanged. `npm test`, `git diff --check`.

## Comments
