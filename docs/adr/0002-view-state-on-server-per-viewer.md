# View state is kept on the server, per viewer, apart from the Document

View state (pan/zoom, selection, per-node view settings like a fold's zoom, open panels) is held by the server per viewer, never in the Document and never undoable. It lives on the server rather than in browser local storage so an agent can see what the user is looking at. (There was once a headless client that reproduced a viewer's view for screenshots; ADR 0014 removed it.)

## Considered Options

- **In the Document**: rejected; tabs fight over zoom and pans pollute undo history.
- **Browser-local only**: rejected; invisible to agents.
