# The Local server is an offline copy of your Account

A Local server holds every Document an Account owns, its whole Library, and each Document shared with the Account that it has opened, and keeps them all in sync with the cloud. It syncs using one of the Account's API keys, so it can do only what an API key can (ADR 0020). There are no local-only Documents, so there is never a question of which copy is the real one, and the Local server always knows the username that `owner/name` needs (ADR 0019). A Document is known by a random id made wherever it is created; its name is only a label, since three Documents called *poster* (one made offline, one in the cloud, one shared) must coexist.

## Considered Options

- **Each Document chosen to be local-only or linked**: works without an Account and keeps private work on the machine, but a local-only Document's components have no owner to be named after, and every Document gains a state to show and explain.

## Consequences

- A Local server's copy can hold changes the cloud refuses: edits made offline after the person lost edit access, or to a Document deleted meanwhile. Automerge cannot take changes back out of a copy, so the Local server first saves its copy as a new Document the person owns, with the component versions it uses, then rebuilds the original from the cloud and tells the person. Nothing made offline is lost, and the original stays as its Owner decided.
