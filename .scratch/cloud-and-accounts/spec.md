# Cloud, Accounts and sharing

**Status:** ready-for-agent

Decisions behind this spec: ADRs 0014–0025, and `.scratch/cloud-and-accounts/grilling.md` for the smaller product decisions. Terms are as defined in `GLOSSARY.md`.

## Problem Statement

local-publisher runs only on one person's machine, as a Node server with Documents in a folder and components in another. Nobody else can open a Document, so there is no way to show work to a client, hand a Document to a collaborator, or work on the same Document together. There are no Accounts, so nothing knows who made an edit beyond "a tab" or "an agent", and components belong to no one: every Document shares one folder of them, so changing a component for one Document silently changes every other Document that uses it. Agents can only work when the person's own machine is running the server.

## Solution

The same server runs in the cloud (a Cloudflare Worker with a Durable Object per Document) and on a person's own machine (the Local server, the same code under `wrangler dev`). People sign up for an Account and get a username. Documents live in the cloud; each Local server keeps an offline copy of its Account's Documents and Library and merges with the cloud when it reconnects, so a person and their local agents can keep working on a train.

A Document can be shared like a Google Doc: people are given a Role (view or edit), anyone with edit can add others, and the Owner can open it to anyone with the link (off, view, or edit). Several people, tabs and agents can edit at once; their edits merge, and each person's ⌘Z takes back only their own Account's changes.

Components move into a virtual file system. Each person has a Library of components named `owner/name`, which agents edit with file commands. A Document holds the exact Component versions its nodes use, so it never changes because someone kept working elsewhere; when a newer version of one of its components exists in your Library, the Document offers to update. Core components ship with the app as `core/…`. Because components are code that runs in everyone's browser, the app asks before running code made by someone you have not trusted.

## User Stories

### Accounts and signing in

1. As a new person, I want to sign up with an emailed link, so that I need no password.
2. As a new person, I want to sign up with GitHub or Google, so that I can start with an account I already have.
3. As a new person, I want to choose a username at sign-up, so that my components are named after me.
4. As a new person, I want to be told my username can never change, so that I choose it with care.
5. As a new person, I want usernames limited to lowercase letters, digits and `-`, and `core` refused, so that names work as paths and never pass for Core.
6. As a person, I want to stay signed in across visits, so that I am not asked to sign in every time.
7. As a person, I want to sign out, so that a shared computer does not keep acting as me.
8. As a new Account, I want to start with the Core components already in my Library, so that I can make a Document straight away.
9. As a person, I want a Documents page listing Documents I own and Documents shared with me, so that I can find my work.
10. As a person, I want to create a Document from the Documents page, so that I can start new work.
11. As a person, I want to rename a Document freely, even to a name another Document has, so that names are labels and not identities.
12. As a person, I want each Document's address to stay the same when it is renamed, so that links I have shared keep working.

### Sharing

13. As an Owner, I want to give an Account view or edit on my Document by username or email, so that I can show or collaborate on my work.
14. As someone with edit, I want to give another Account view or edit, so that I can bring in help without waiting for the Owner.
15. As an Owner, I want to see who has access, with which Role and who gave it to them, so that I know why each person is there.
16. As an Owner, I want to change someone's Role or remove them, so that I stay in control of who sees my work.
17. As an Owner, I want removing someone or lowering their Role to take effect immediately, even in an open tab, so that access I take away is really gone.
18. As an Owner, I want to set link access to off, view or edit, so that I can share with people I cannot name in advance.
19. As someone opening an edit link while signed out, I want to see the Document and be asked to sign in to edit, so that I know how to join in.
20. As someone who joined through a link, I want my access to end when the Owner turns link access off, so that link access means exactly what it says.
21. As an Owner, I want links never to give access to API keys, so that an agent cannot wander into a Document because its link is public.
22. As an Owner, I want to hand my Document to someone with edit, so that a project can change hands.
23. As an Owner, I want to delete a Document into a trash I can restore from for 30 days, so that a mistaken delete is not final.
24. As someone with view, I want to see the Document evaluate and move around it without being able to edit, so that I can look without risk of changing it.
25. As a person with access to a deleted Document, I want it to disappear from my Documents page and Local server, so that I do not keep working on something gone.

### Working together

26. As an editor, I want edits from other people to appear live on my Board, so that we can work on the same Document at once.
27. As an editor, I want to see who else has the Document open, so that I know who I am working with.
28. As an editor, I want to see what each other person has selected, in their colour, so that we do not edit the same nodes by accident.
29. As an editor, I want my own edits to show instantly while others are editing, so that collaboration never makes the Board feel slow.
30. As an editor, I want the Board to show who made recent edits by their username, so that I can tell my changes from others'.
31. As an editor, I want ⌘Z to take back my Account's latest change, from any of my tabs or agents, so that I never undo someone else's work.
32. As an editor, I want undo to leave alone any field someone else has changed since, so that my undo never destroys their later work.
33. As an editor, I want ⌘⇧Z to redo what I undid, so that undo is safe to try.
34. As a person, I want my pan, zoom and selection to stay mine and per tab, so that collaborators never move my view.

### Running other people's code

35. As a person opening a Document with components made by someone I have not trusted, I want to be asked whether to run their code, naming them and how many components, so that no stranger's code runs without my say.
36. As a person, I want my answer remembered for that Account in every Document, so that I am not asked again about people I trust.
37. As a person, I want to be asked about whoever made each version, not whoever is named in `owner/`, so that someone else's version of `alice/ribbon` cannot run under Alice's name.
38. As a person, I want my own versions and Core to run without asking, so that my own work never prompts me.
39. As a person who declines, I want the Document to open with those nodes marked as not run and everything downstream showing no value, so that I can still look at the rest.
40. As a signed-out visitor, I want to be asked each time, with my answer lasting only for that tab, so that I can still view a public Document.
41. As a person, I want to review and remove Accounts I trust, so that I can change my mind.

### Components, Library and versions

42. As a person, I want my Library to hold my components and other people's components I have added, so that I have one place for all the components I use.
43. As a person, I want to add a component from a Document shared with me to my Library, keeping its `owner/name`, so that I keep receiving its updates.
44. As a person, I want to Duplicate someone's component into a new component of my own, so that I can take it in my own direction.
45. As a person, I want every component in my Library to have a Draft I and my agents can freely change, so that work in progress never reaches a Document by accident.
46. As a person, I want a Draft to become a Component version only when a Document takes it, so that several file writes make one version, not many half-finished ones.
47. As a person, I want to add a component from my Library to a Document, so that I can use it there.
48. As an editor, I want a Document I open to offer an update when my Library holds a version descending from the one the Document has, so that I can bring my improvements in.
49. As an editor, I want to choose "not now" and have the Document remember it, so that I am not nagged.
50. As someone with view, I want never to be offered updates, so that I am not asked to change what I cannot edit.
51. As an editor, I want updating a component to be a Transaction I can undo, so that a bad update is easy to back out.
52. As a person, I want versions labelled by who made them and when, so that I can tell two versions apart.
53. As a person, I want my version of `alice/ribbon` and Alice's own next version to be siblings, so that neither silently replaces the other.
54. As a person, I want to swap a Document deliberately between sibling versions, so that I can choose whose change to use.
55. As a person, I want a Document to keep working after the component's author edits, renames or deletes it in their Library, so that shared work is never broken from outside.
56. As a person, I want to download a whole component folder, so that I can keep a copy or read it in my editor.
57. As a person, I want Core components to update with the app, offered to Documents as a new version like any other, so that I get fixes without surprises.

### The Local server

58. As a person, I want to run the Local server on my machine with my Account's API key, so that I can work with no connection.
59. As a person, I want all my Documents and my Library on the Local server, so that I never wonder which copy is real.
60. As a person, I want Documents shared with me to be kept on the Local server once I have opened them, so that I can keep working on them offline.
61. As a person, I want edits I make offline to merge with the cloud when I reconnect, so that working offline costs me nothing.
62. As a person, I want Documents I create offline to appear in the cloud when I reconnect, so that offline work is not second-class.
63. As a person who lost edit (or whose Document was deleted) while I was offline, I want my offline edits saved as a new Document I own, with the component versions it used, so that I lose nothing.
64. As that person, I want to be told when this happens, so that I know where my work went.
65. As a person, I want a Draft file changed both locally and in the cloud while apart to keep both copies side by side, so that neither change is lost or merged into broken code.
66. As a person, I want code by people I already trust to run offline, so that the Local server works without the cloud.
67. As a person, I want sharing, link access and Trust to be changed only in the cloud, so that the Local server's key can never change who sees my work.
68. As a person, I want ⌘Z after reconnecting to take back my most recent change by time, wherever I made it, so that undo still makes sense after a merge.

### Agents

69. As a person, I want to create and revoke API keys in my account settings, so that I control which agents can act as me.
70. As an agent with an API key, I want to create, read and edit Documents my Account can, at its Role on each, so that I can do real work.
71. As an agent, I want to list, find, read, write, make folders in, copy, move and remove files in my Account's Library, so that writing components feels like working with files.
72. As an agent, I want to reload components for a Document, turning the Drafts it uses into versions and updating the Document to them, so that the person sees my component changes on their Board.
73. As a person, I want my agents' edits to count as mine for undo, so that I can take back what an agent did from the Board.
74. As a person, I want versions my agent writes to count as mine for Trust, so that my agents' components run for me without a prompt.
75. As a person, I want API keys to be unable to share, change link access, change Trust, make or revoke keys, or delete Documents, so that a confused or manipulated agent can only make edits I can undo.
76. As an agent, I want evaluated outputs and screenshots from a tab of my own Account that has the Document open, so that I can check my work.
77. As an agent, I want a clear "no viewer connected" answer when none of my Account's tabs has the Document open, so that I know to ask the person to open it.
78. As a person, I want my agent never to read another person's open tab, so that an agent cannot see someone else's screen.
79. As a local agent, I want to use the Local server's MCP endpoint without a key, so that I can work offline on my own machine.
80. As a cloud agent, I want an MCP endpoint that takes my API key, so that I can work when my machine is off.

### Existing work

81. As the existing user, I want every Document in today's `documents/` folder imported into my Account, so that I keep all my work.
82. As the existing user, I want today's components split into `core/…` and `aaryan/…`, and every Document's nodes renamed to match, so that the imported Documents evaluate exactly as before.
83. As the existing user, I want to be told that imported Documents start with an empty undo history, so that I am not surprised.

## Implementation Decisions

### Runtime and routing

- One codebase: a Cloudflare Worker, a Durable Object class for Documents, and a Durable Object class for Libraries. The cloud deploys it; the Local server runs it under `wrangler dev` with on-disk state. There is no Node server; the document service, the `ws` dependency and the Playwright headless client are removed (ADRs 0014, 0016).
- The Worker is bundled by wrangler; nothing the browser loads is built (ADR 0004 still holds for the browser).
- One configuration value selects the mode. **Cloud**: Better Auth runs, D1 holds the Account index. **Local**: no authentication; the Worker acts as the one Account whose API key it is configured with, and runs a sync loop to the cloud.
- The Worker serves the app, the Documents page, the account settings page, the Core components, fonts and previews. It authenticates every request and websocket upgrade, resolves the caller's Role on the Document, and forwards to that Document's Durable Object with the Account, the Role and how it was obtained (direct, link, API key). Durable Objects are reachable only through the Worker and trust these.
- Documents are addressed by a random id made wherever the Document is created; names are labels. Document URLs carry the id.
- Fonts are a fixed list served from R2; the endpoint that read the machine's installed fonts goes. Previews move to R2, keyed by Document id; anyone with edit may replace one.

### Authentication and access (ADR 0020)

- Better Auth in the Worker with D1: emailed-link and GitHub and Google sign-in, sessions in cookies, and its API-key support for agents and Local servers.
- D1 tables beside Better Auth's own: Documents (id, Owner, name, link access, created, updated, deleted at), Roles (Document, Account, view or edit, given by), Trust (Account, trusted Account), and per-Document "not now" answers to update prompts.
- An **Access** module, pure and platform-free, answers what a caller may do with a Document: given the Owner, the caller's Role if any, link access, whether the caller is signed in, and whether they came with an API key, it returns which of these are allowed: view, edit, add people, remove people and change Roles, set link access, hand over, delete. API keys never get add people, link access, Trust, keys, hand over or delete, and never gain access through a link. Signed-out callers never get edit.
- When a Role changes or is removed, or link access changes, the Worker tells the Document's Durable Object, which updates or closes the affected Viewers' connections.

### The Document room (ADRs 0015, 0021, 0025)

- A **Document room** module, platform-free, holds what a Document's Durable Object does: it is given storage and a way to send to Viewers, and it holds the Automerge copy of the Document. The Durable Object is a thin adapter over it.
- Browsers keep today's model: an immutable Document with structural sharing, confirmed plus pending Transactions, and gesture previews. They send Transactions; the room applies each one to its Automerge copy, and sends the applied Transaction to every Viewer exactly as today. The browser never loads Automerge.
- A Transaction is stored with its name, author and inverse, carried with its Automerge change, so the Log and the undo order travel when copies merge.
- Authors become Accounts. Each Viewer is an Account plus a client (a tab or an agent); the Board shows the Account's username.
- Undo and redo are per Account, ordered by time. An undo applies the inverse of the Account's latest not-yet-undone Transaction, leaving out every Operation whose field another Account has changed since.
- Transactions from Viewers with view only, or from callers whose Role was removed, are refused with the existing rejection message.
- A room syncs with a peer room (the Local server's copy with the cloud's) over the Automerge sync protocol. When a sync brings in changes, the room sends Viewers the difference as one Transaction of Operations named after the merge, so the browser's pending handling is unchanged.
- When the cloud refuses a Local copy's changes (the Account lost edit, or the Document was deleted), the Local room saves its copy as a new Document owned by the Account, with the component versions it holds, rebuilds the original from the cloud, and reports this to the person.
- View state stays per Viewer in the room, never in the Document. Presence (who is here and their selection) is sent to every Viewer from the View states the room already holds.
- Rename-follows-selection, snapshots and recent-Log-on-subscribe keep working as today, by Document id.

### Components, Libraries and versions (ADRs 0017, 0018, 0019, 0024)

- A node's `component` is an `owner/name`. A Document gains a section mapping each `owner/name` it uses to the id of the Component version it holds. Adding a component, updating it and swapping it are ordinary Transactions on that section, so they are undoable and merge like any other edit.
- A Component version is immutable: an id, the version it came from, the Account that made it, when, and its files. Version files are stored once, by content hash, in R2, so the same code in many Documents and Libraries costs nothing extra. Versions are never deleted.
- A **Library** module, platform-free, is wrapped by a Durable Object per Account. It holds, per component: its Draft (files as they are now) and the version tree the Account knows. It offers the file commands (list, find, read, write, make folder, copy, move, remove) over paths of the form `owner/name/…`, where earlier versions are read-only and the Draft is writable; "take" (make a version from a Draft for a Document); "add" (bring a component and its versions in from a Document, keeping `owner/name`); "duplicate" (a new component under the Account's own username); and which of its versions descend from a given one.
- Reloading components for a Document takes the Drafts of the components that Document uses and updates the Document to the new versions. A Draft unchanged since its last version makes no new version.
- Libraries on a Local server and in the cloud sync: versions by collecting all of them; Draft files file by file, a file changed on only one side taking that side, and a file changed on both kept twice, the other copy saved beside it as `<name>.conflict-<where>-<when>.<ext>`.
- Core components stay in the repo. A deploy turns each changed one into a new version of `core/<name>` whose parent is the previous Core version, and every Library includes Core.
- Browsers load component modules by version: module URLs carry the version id, so they never change and can be cached forever. This replaces the `/modules/<generation>/…` reload path.
- When a Document is opened, the browser is told, for each component, whether a newer version descends from the Document's in the person's Library (for people with edit, unless they answered "not now"), and who made each version, for Trust.

### Trust (ADR 0023)

- Before evaluation, the browser compares the Accounts that made the Document's versions with the person's Trust (Core and the person's own versions always pass). If any are untrusted it asks once, naming them and how many components; declined nodes are marked not run and evaluation treats them like errored nodes.
- Trust is read from D1 in the cloud; the Local server reads it through its API key and keeps a copy for offline use. Trust can only be changed in the cloud, signed in.
- Signed-out visitors' answers live only in the tab.

### Agents and MCP (ADR 0014)

- The agent tools take Document ids, and gain the Library file commands and "reload components for a Document". Creating a Document is allowed with an API key.
- The MCP endpoint is served by the Worker. In the cloud it requires an API key; on the Local server it requires none.
- Outputs and screenshots are requested only from Viewers signed in as the agent's own Account; with none connected the tool answers "no viewer connected". There is no headless fallback.

### Migration

- A one-off import reads today's `documents/` folders, renames each node's bare component to its `core/…` or `aaryan/…` name, records the Component versions it uses (made from today's component files), and creates each as a new Document owned by the existing user's Account, its current state as its first change. Old Logs are not carried over.
- The split of today's components into Core and `aaryan/` is drafted and reviewed before the import runs.

## Testing Decisions

- Good tests check behaviour someone could see from outside a module: what a Viewer receives, what a room or Library returns, what Access allows. They never check how Automerge or storage is used inside. Documents passed in are deep-frozen, as today, so a mutation fails loudly.
- **Seam 1, platform-free modules, `node:test` with in-memory storage handed in:**
  - **Document room**: Transactions applied and broadcast; refusals for view-only and removed Roles; per-Account undo across several tabs and an agent of one Account; undo leaving alone fields another Account changed since; two rooms ("local" and "cloud") edited apart then synced, converging, with Viewers receiving the merge as one Transaction; refused offline changes becoming a new Document; undo by time after a merge; presence.
  - **Library**: file commands over Drafts; versions read-only; "take" making exactly one version from several writes and none from an unchanged Draft; add keeping `owner/name`; duplicate making a new name; descendants and siblings in the version tree; two Libraries synced, including conflict copies.
  - **Access**: a table of callers (Owner, edit, view, link view, link edit signed in and out, API key, removed) against every action.
  - **Agent tools**: as today, over a room and a Library.
  - Prior art: the document service, transactions, rename and agent tools tests, and the optimistic Document tests for the browser side, which should keep passing unchanged.
- **Seam 2, a few whole-Worker tests in Miniflare over HTTP and websockets**, for what the modules cannot show: a session or API key reaching the Document's Durable Object with the right Role; a removed Role closing an open connection; an API key refused when it tries to manage; a Local Worker and a cloud Worker syncing a Document and a Library.
- Better Auth itself is not tested; only that the Worker turns its answer into an Account.

## Out of Scope

- Isolating each Document on its own origin (ADR 0023 leaves it possible later).
- Browser tabs editing offline without a Local server.
- Merging Draft files as text.
- Per-tab undo.
- Organisations, teams, groups and Roles beyond view and edit.
- Comments, notifications and email beyond sign-in links.
- Billing, quotas and usage limits.
- A browsing UI for a component's whole version tree, beyond update and swap.
- A headless client in any form, including Cloudflare Browser Rendering.
- PDF and MP4 renderers (unchanged plans).

## Further Notes

- Decided while writing this spec, not in the grilling, so worth a look: a Durable Object per Account for the Library; version files content-addressed in R2; Transactions (name, author, inverse) carried with their Automerge changes; a merge reaching browsers as one Transaction of Operations.
- Operations must apply sensibly to a copy that has diverged: a `set` on a node removed elsewhere is left out, not thrown, when a merge is replayed for Viewers.
- Docs to update when this lands: `docs/principles.md` (Node, Playwright, components on disk, "local"), `docs/mcp.md` (headless fallback, file tools), and ADR 0002's mention of the headless client.
