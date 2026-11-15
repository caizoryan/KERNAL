# Authentication runs in the Worker with Better Auth and D1; Document Durable Objects enforce Roles

In the cloud, the Worker authenticates every request and websocket upgrade (a session cookie, or an API key for agents) with Better Auth, whose users, sessions and API keys live in D1. D1 also records who holds which Role on which Document, since "Documents shared with me" is a query across Documents. The Worker forwards each connection to the Document's Durable Object with the account and its Role; Durable Objects are reachable only through the Worker, so they trust that, and they refuse changes from anyone who may only view. When a Role changes or is removed, the Worker tells the Durable Object, which updates or closes that person's open connections. The local server runs no authentication: it listens only on the person's own machine, acts as them, and uses their API key when syncing with the cloud.

## Considered Options

- **Authentication inside Durable Objects**: either one global auth object (a single-region bottleneck) or account data copied into every Document.
- **Cloudflare Access**: built for teams behind a gateway, not public sign-up.
- **A hosted provider (Clerk, Auth0, WorkOS)**: another service holding the users.
- **Hand-written sessions and OAuth**: small, but the place where mistakes cost most.

## API keys edit, they never manage

An API key acts as its Account for creating Documents, reading and editing Documents (at the Account's Role on each) and working in its Library, but cannot share, change link access or Trust, create or revoke keys, or delete Documents; those need a signed-in browser. A confused or manipulated agent can then only make edits, which undo reverts (ADR 0021), never change who can see a person's work or what code they run.

The Local server syncs with an API key too, so it can do no more than an agent: sharing, link access and Trust are changed only in the cloud, signed in. It can read the Account's Trust, so code from people already trusted runs offline; trusting someone new needs the cloud.

People sign in with an emailed link or with GitHub or Google; there are no passwords.
