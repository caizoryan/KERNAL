# Browsers send Transactions; Automerge stays on the servers

Browsers keep today's model: an immutable Document (ADR 0013), confirmed plus pending Transactions, and gesture previews. They send Transactions to the Document's Durable Object, which applies them as Automerge changes and sends each applied Transaction back to every Viewer. Only servers (the cloud and Local servers) hold Automerge copies and sync them with each other (ADR 0015). The browser needs no WASM and no merge logic, and the Board, the evaluator and agents keep working with plain Operations; working offline is the Local server's job, not the browser's.

## Considered Options

- **Each browser holds its own Automerge copy**: browser tabs could edit offline without a Local server, at the cost of WASM in every page, a second Document model beside the Board's immutable one, and undo and previews rebuilt on Automerge.

## Consequences

- Within one server, Transactions from its Viewers still apply in arrival order. Merging happens only between servers, so an Operation must still apply sensibly when replayed onto a copy that has diverged.
