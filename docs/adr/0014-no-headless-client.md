# No headless client: agents see rendering only through connected viewers

Evaluation still runs only in the browser (ADR 0001), but the server no longer launches a headless browser when no viewer is connected. An agent asking for outputs or a screenshot is served by a connected browser viewer of that Document, or told that none is connected. The server is meant to run in a Cloudflare Durable Object as well as locally, and a Durable Object cannot launch Playwright; carrying a second hosting story just for agents' rendering was not worth it.

## Considered Options

- **Keep Playwright locally, Cloudflare Browser Rendering in the cloud**: two headless paths to keep alike, a paid service, and an extra browser per Document for something a person usually has open anyway.

## Consequences

- Rendering for agents depends on a person having the Document open. Reading and editing the Document do not.
- ADR 0002's reason "the headless client can reproduce a viewer's view" no longer applies; View state stays on the server so agents can see what a person is looking at.
- An agent renders only through Viewers signed in as its own Account. Another person's open tab is never asked for outputs or screenshots, so an agent cannot see someone else's screen.
