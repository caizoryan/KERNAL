# Document lives on the server; evaluation happens in the browser

The server holds the Document (nodes, edges, variables) and is its source of truth; browsers connect over a websocket and send edits to it. Evaluation (resolving inputs, running component transforms, producing outputs) runs in the browser, never on the server. Evaluation is a computation *of* the Document, not part of it, so it lives where the interaction is; the Document lives where it is most stable. Evaluated values are ephemeral: never persisted, never sent back as truth.

## Considered Options

- **Evaluate on the server** (components as DOM-free modules, browsers only draw). Rejected: puts a network round trip inside every interaction, and conflates the stable Document with a fast-changing derived computation.

## Consequences

- Anything that needs evaluated output (screenshots, exports, reading a computed value) needs a running browser client.
- Each connected browser evaluates independently, so evaluation must be deterministic for the same Document.
- When an agent needs evaluated output, the server asks a connected browser client. If none is connected, it launches a headless browser running the same client app. There is only ever one evaluation runtime: the browser client.
