# Documents are Automerge documents, so a local server can sync with the cloud

A Document is stored and exchanged as an Automerge document instead of a server-ordered list of Transactions. A local server keeps its own copy of a Document, can be edited while offline, and merges with the cloud copy when it reconnects; several people editing the same cloud Document merge the same way. This reverses the "Automerge: rejected for now" part of ADR 0003, whose reason (the server is local and always reachable) no longer holds once Documents live both locally and in the cloud.

## Considered Options

- **Keep the server-ordered Log and sync local to cloud by replaying Transactions**: works only while one side is authoritative; edits made on both sides while apart have no merge, only "the server's order wins".
- **Separate local and cloud deployments, moving Documents by export and import**: lightest, but gives up offline editing of a shared Document.
