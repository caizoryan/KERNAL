# One runtime: the server is a Worker with Durable Objects, run locally by `wrangler dev`

The server is a Cloudflare Worker, with one Durable Object per Document, deployed to the cloud and run on a person's own machine by `wrangler dev`. There is no Node server. The local server exists so agents can read and edit Documents and components offline; it keeps its own copies and syncs them with the cloud (ADR 0015). Running the same code in both places means local and cloud cannot drift apart.

## Considered Options

- **A Node server locally, sharing a Document core with the Durable Object**: its one advantage was writing component files straight into a folder on disk, which stopped mattering once components moved into a virtual file system (ADR 0017). Its cost was a second host that would have to copy the Durable Object's single-threaded behaviour, storage and websocket lifetime.

## Consequences

- Local Documents are kept in `wrangler dev`'s on-disk state, not as readable files (ADR 0007's `log.jsonl` and `document.json` were going anyway: Automerge stores Documents as binary).
- The Worker is bundled by `wrangler` (automatically, on `wrangler dev` and `wrangler deploy`, with nothing committed), because its npm dependencies (Automerge, the auth library, the MCP SDK) cannot be loaded unbundled. ADR 0004's no-build rule still holds for everything the browser loads.
