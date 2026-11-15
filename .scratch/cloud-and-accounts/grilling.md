# Cloud, accounts and sharing: what the grilling settled

Input for a spec. Terms are defined in `GLOSSARY.md` (Accounts and sharing; Component, Component version, Draft, Library, Core, Duplicate). The architectural decisions are ADRs; this file keeps the rest.

## Recorded as ADRs

| ADR | Decision |
|---|---|
| 0014 | No headless client; agents render only through Viewers of their own Account |
| 0015 | Documents are Automerge documents; Local servers and the cloud merge |
| 0016 | One runtime: a Worker plus a Durable Object per Document, locally under `wrangler dev`; the Worker is bundled, the browser is not |
| 0017 | Components live in a virtual file system (ls, find, read, write, mkdir, cp, mv, rm); Draft conflicts keep both copies |
| 0018 | A Document holds the component versions it uses; versions are never deleted |
| 0019 | Components are `owner/name`; versions form a tree; a Draft becomes a version when a Document takes it |
| 0020 | Better Auth in the Worker with D1; Durable Objects enforce Roles; API keys create, read and edit but never manage; the Local server uses an API key; sign-in by emailed link, GitHub or Google |
| 0021 | Undo reverts your Account's changes and keeps fields others changed since |
| 0022 | The Local server is an offline copy of your Account; Documents are known by random ids; refused offline edits become a new Document |
| 0023 | Ask before running others' code; Trust follows who made each version; no origin isolation |
| 0024 | Core components ship with the app as `core/…` |
| 0025 | Browsers send Transactions; Automerge stays on the servers |

Superseded: 0003 (by 0015, 0021), 0007 (by 0015, 0016).

## Product decisions (not ADRs)

- **Update prompt**: only people with edit, and only when their Library holds a version descending from the Document's. "Not now" is remembered per Document.
- **Deleting a Document** moves it to a trash for 30 days; Local servers drop their copies.
- **Ownership** can be handed to someone with edit. Component names do not change with it.
- **Usernames**: lowercase letters, digits and `-`; chosen at sign-up; permanent; never `core`.
- **Signed-out visitors** (view link) are asked about Trust every time; the answer lasts for that tab.
- **Presence**: Viewers see who else is here and each person's selection, in that person's colour.
- **View state** stays per Viewer (per tab) and does not follow a person between devices.
- **MCP**: the cloud endpoint takes an API key; the Local server's needs none. Tools are the file commands plus today's Document tools. Outputs and screenshots answer "no viewer connected" when none of the agent's Account's Viewers has the Document open.
- **Previews** and the **prebaked fonts** live in R2. Anyone with edit may replace a preview. Fonts are a fixed set whose licences allow serving them.
- **Trust offline**: the Local server reads the Account's Trust, so trusted people's code runs offline; trusting someone new needs the cloud.

## Migration

- A one-off import of today's `documents/` into the owner's Account. Each Document's current state becomes its first Automerge change; old Logs (and their undo history) are dropped.
- Bare component names become `core/…` or `aaryan/…`.
- **To do**: draft the split of today's 81 components into Core (general building blocks: shapes, frame, colour, group, arithmetic, renderers' inputs) and `aaryan/` (project-specific: `wg-*`, `swirl`, `ribbon`, `kaleidoscope`, …) for review.

## Docs to update when the work lands

- `docs/principles.md`: Node server, Playwright, components on disk, "a local … tool".
- `docs/mcp.md`: headless fallback, new file tools.
- ADR 0002's mention of the headless client.
