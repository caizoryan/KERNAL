# Local Publisher

Local Publisher is a browser-based node-graph tool for making graphics. A **Document** saves the graph: its nodes, the edges that connect them, and the component versions those nodes use. On the **Board**, you arrange and wire the nodes. The browser evaluates the graph and renders the results.

The same Worker runs locally or in the cloud. It holds the Document, while connected browsers evaluate it. Every edit is a **Transaction**, whether it comes from a person on the Board or an agent using [MCP](mcp.md).

## Where to start

- [Goals and principles](principles.md) explains what the project is trying to make possible.
- [Glossary](../GLOSSARY.md) defines the vocabulary used in the app and the code.
- [Components and reference ports](components.md) covers how values move between components.
- [Architecture decisions](./adr/) records why the system works the way it does, including decisions that were later superseded.

## Working with Document history

Open **History** on the Board and move the slider to see the Document after an earlier Transaction. This changes only your view: collaborators can keep editing. The past is read-only. Move the slider to the end to return to the live Document.

- **Restore** applies the past state to the live Document as a *new* Transaction. Undo reverses it. Restoring the whole Document also restores its component versions; restoring one node brings back its data and incoming edges while keeping the current component version. Fields no longer in its Schema are reported and left out.
- **Branch from here** creates a separately owned Document with the history up to the chosen position. Use the Branch picker to switch Documents. A Branch remains usable if the original is deleted.
- **Merge into original** sends changes from a Branch to its parent; **Update from original** brings changes the other way. Review the changes and conflicts before accepting. You need edit access to the Document receiving changes.
- Use a **Named version** to find a position again. Names are shared with everyone who can view the Document; editors can add or remove them.

Agents can read the same historical states with [`get_document` and `get_log`](mcp.md), without opening a Board.

## A map of the repository

| Directory | What lives there |
| --- | --- |
| [`app/`](https://github.com/caizoryan/KERNAL/tree/main/app) | The Board, browser UI, renderers, and export. |
| [`core/`](https://github.com/caizoryan/KERNAL/tree/main/core) | Graph evaluation, transaction logic, and the shared graphic language. |
| [`components/`](https://github.com/caizoryan/KERNAL/tree/main/components) | The component definitions shipped with the app. |
| [`room/`](https://github.com/caizoryan/KERNAL/tree/main/room) | Document rooms and per-viewer view state. |
| [`worker/`](https://github.com/caizoryan/KERNAL/tree/main/worker) | Worker routes, storage, accounts, and collaboration. |
| [`library/`](https://github.com/caizoryan/KERNAL/tree/main/library) | The component Library and its version model. |
| [`agent/`](https://github.com/caizoryan/KERNAL/tree/main/agent) | Tools for reading and editing Documents. |

## Run it locally

```sh
npm ci
npm start
```

Open the [app](/) at `http://localhost:4173`. The documentation lives at `/docs` on the same server.
