# Local Publisher

Local Publisher is a browser-based node-graph tool for making graphics. A **Document** saves the graph: its nodes, the edges that connect them, and the component versions those nodes use. On the **Board**, you arrange and wire the nodes. The browser evaluates the graph and renders the results.

The same Worker runs locally or in the cloud. It holds the Document, while connected browsers evaluate it. Every edit is a **Transaction**, whether it comes from a person on the Board or an agent using [MCP](mcp.md).

## Where to start

- [Goals and principles](principles.md) explains what the project is trying to make possible.
- [Glossary](../GLOSSARY.md) defines the vocabulary used in the app and the code.
- [Components and reference ports](components.md) covers how values move between components.
- [Architecture decisions](./adr/) records why the system works the way it does, including decisions that were later superseded.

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
