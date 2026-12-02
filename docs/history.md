# How the architecture got here

A short history of Local Publisher's rewrite, from the first plan on 17 October 2026 to the work on Document history at the end of November. It follows the [decision records](adr/) in order: what each wave decided, what it replaced, and what it left behind. For what the app does today, see [Features and capabilities](features.md).

## Before the rewrite

The first Local Publisher was a browser node-graph tool for generative graphics and printed matter: folds, booklets, impositions, ghost layouts. Its look and its components were worth keeping, but the foundation was not:

- The server didn't start, and its file API allowed path traversal.
- Undo was broken: drags weren't undoable, batches undid in the wrong order, and removing several things lost data.
- Evaluation wrote derived values into the saved Document, which forced a second `_data` slot as a workaround.
- Values flowed by re-entering a global store with no ordering, so cycles overflowed the stack.
- Every component managed its own state, DOM and animation loop.
- Variables and Functions were tricks against the store, and Functions were lost on save.
- About 280,000 lines of p5 and q5 were vendored in.
- Agents had no way to take part.

The rewrite set out to keep the logic and the visual language, and to rebuild the app as two things: a **graphics engine** (marks, a render-agnostic language in points) and a **relational engine** (a constrained environment where a component is mostly a schema and a pure transform).

## 17 October: the foundations

The first eight decisions were written on the day the rewrite was planned, and most of them still stand.

- **The Document lives on the server and evaluation runs in the browser** (ADR 0001). The Document is the stable truth, and its evaluation is a fast-changing computation that lives where the interaction is. Its results are never saved.
- **View state lives on the server, per viewer** (ADR 0002), so an agent can see what a person is looking at.
- **Edits are named Transactions in a server-ordered Log** (ADR 0003). Undo reverted the latest transaction, whoever made it. Automerge was considered and rejected "for now": with one local server it would cost a WASM dependency for little gain. The ADR set one rule to keep that door open: clients only ever send Transactions.
- **No build step** (ADR 0004). Solid is vendored as plain ES modules and used without JSX, so an agent can write a component file and a reload picks it up.
- **One shared Clock** (ADR 0005) replaced the old per-node animation loops.
- **Native Canvas and hand-written SVG renderers** (ADR 0006). This dropped p5 and q5. PDF and MP4 were left for later.
- **Storage was a `log.jsonl` plus a `document.json`** in a folder per Document (ADR 0007), readable by people and agents.
- **Handles are closures sent over explicit Handle edges** (ADR 0008), so the Document records which Frame edits which node.

The first tickets made one Document work end to end, made Transactions trustworthy and durable, built Board editing and evaluation, and migrated the old app's Documents. Those Documents became reference Documents, paired with the marks the old app drew, and the new app had to draw the same marks. The same day, the MCP tools let agents read and edit Documents, see results and reload components.

## Mid to late October: making things to work with

- **Bitmaps live in browser memory** (ADR 0009, 18 October). The shader component keeps its pixels in a canvas it owns. Marks carry that canvas, it is drawn directly and it is encoded only on export.
- View levels, view modes and the keyframe editor followed (19–20 October).
- **Tie lists live on edges** (ADR 0010, 27 October). An edge knows the order of the ties it passes through, so cloning an edge carries its ties for free.
- **References are edges that outlive their source** (ADR 0011, 30 October). Picking `@node.output` makes an ordinary edge marked as a Reference rather than text in a field. This set a pattern used later: new ways of connecting are still edges.

## 9 November: the overhaul

A performance audit found a node drag costing 26–31 ms on a large Document, with about 13,500 Solid computations. The overhaul that followed changed the core data model:

- **Documents became immutable values that share structure** (ADR 0013). A Transaction now copies only the path it touches, instead of `structuredClone`-ing the whole Document. Untouched nodes keep their identity, so the evaluator and the Board can tell what changed.
- **Movable Handles say how their node moves** (ADR 0012). A pure `move` on each Handle lets a group move or a nudge become a single Transaction.
- A Board view model, one edit-gesture module and an evaluator that stays quiet when nothing is dirty. Panning the large Document dropped from 13.1 ms to 6.7 ms, and from 3,789 Solid computations per move to 21.

Tune mode, the Outline, the Spotlight, dark mode and a Figma-like Inspector arrived around the same time.

## 15 November: cloud, Accounts and Automerge

On 15 November the project stopped being a single-person tool on one machine. Twelve decisions (ADRs 0014–0025) were written that day, and several of them reversed earlier ones.

- **Automerge after all** (ADR 0015). Once Documents lived both locally and in the cloud, the old reason for rejecting a CRDT ("the server is local and always reachable") no longer held. This reversed the ordering half of ADR 0003.
- **One runtime** (ADR 0016). The Node server was retired. The server is now a Cloudflare Worker with a Durable Object per Document, run locally by `wrangler dev`. This replaced ADR 0007's readable files with Automerge binaries in Durable Object storage.
- **No headless client** (ADR 0014). A Durable Object can't launch a browser, so agents now see rendering only through tabs a person has open. ADR 0002's second reason, reproducing a viewer's view headlessly, went with it.
- **Browsers send Transactions; Automerge stays on the servers** (ADR 0025). This kept the immutable Document, previews and plain Operations in the browser, with no WASM. ADR 0003's rule paid off: because clients only ever sent Transactions, the storage underneath could change.
- **Undo reverts your Account's changes** (ADR 0021). It keeps fields others changed since, which replaced ADR 0003's single undo order. With sharing, ⌘Z could otherwise undo a collaborator's work.
- **Components moved into a virtual file system** (ADR 0017) and are **named `owner/name` with a tree of versions** (ADR 0019).
- **A Document holds the component versions it uses** (ADR 0018), so it never changes under its readers.
- **Core components ship with the app** (ADR 0024).
- **Ask before running other people's code** (ADR 0023). This was chosen over isolating each Document on its own origin, which remains possible later.
- **Authentication runs in the Worker** with Better Auth and D1 (ADR 0020). Roles are enforced by the Document's Durable Object, and API keys can edit but never manage.
- **The Local server is an offline copy of your Account** (ADR 0022). There are no local-only Documents, so there is never a question of which copy is real.

Sharing with Roles, API keys, local sync, the Documents page with previews, and served fonts all landed within the same day.

## 23 November: wiring, rethought

With Automerge underneath and real Documents in use, the wiring model was simplified in four decisions on one day.

- **Edge order is a key on each edge** (ADR 0026). Automerge sorts a map's keys, so the order of `edges` was lost on every load and merge. Each edge now carries a fractional-index `order` instead.
- **Groups pass on the Handles wired into them** (ADR 0027). Nested Handles, placements with matrices, levels and pass-through arrived, along with Entering a group.
- **Handles travel with marks** (ADR 0028), the same day. Every link had needed two parallel edges, one for marks and one for the Handle, and a missing Handle edge failed silently. Handle edges and ports were removed, and evaluation now works out the Handles from the marks edges. This superseded ADR 0008's explicit Handle edges and ADR 0027's `handle` ports. The closures, placements and levels stayed.
- **Expressions are edges with a text source** (ADR 0029). `=@circle.x + 15` is stored as an edge from its text, following the pattern ADR 0011 set for References. Field References (`#node.field`) came with it.

## 26–30 November: richer editing and history

- **Text is edited with ProseMirror's model and the app's own view** (ADR 0030), and **styled text is Runs laid out on baselines** (ADR 0031). One layout now serves canvas, SVG and the editor, which ended a 0.13em gap between the two renderers.
- **Containers replace Clusters** (ADR 0032, 28 November). There is now one way to group nodes on the Board, and dropping a node into a Container wires it too. The radial menu landed the same day.
- **The svg node keeps its drawing as a tree** (ADR 0033, 29 November), so its elements and points can be edited by hand. Polygon, morph and rows arrived alongside it.
- **Handles cross Function calls** (ADR 0034, 30 November). This reversed ADR 0028's cut-off. Each call draws its own copy, and dragging one edits the shared body.
- **History is read from the Log, and Branches are Documents** (ADR 0035, proposed). Automerge already keeps every change, so the History slider, Restore, Branches, merges and Named versions need no new storage.
- **A Core version's id is its files** (ADR 0036, in progress on this branch). Local and cloud servers that publish the same Core code now give it the same id, so Documents move between them without missing code.

## Patterns across the record

- **Local first, then shared.** The first wave assumed one person and one machine: a server-ordered Log, files on disk, one undo order. Cloud and Accounts replaced each of those with something that merges. The foundations that survived were the ones about where computation lives (0001, 0004, 0005, 0006, 0013).
- **Explicit wiring gave way to derived wiring.** Handles went from their own edges (0008) to `handle` ports (0027) to following marks (0028) to crossing Function calls (0034). Each step removed something a person had to wire and could forget.
- **Connections stay edges.** Drawn edges, References, Field References and Expressions are all edges, so ordering, cycles, rename, paste and Focus understand each of them without special cases.
- **Merging shapes the data.** Edge order became a key (0026), Core ids became content hashes (0036), and Restore is a new Transaction rather than a rewind (0035), all because copies must merge cleanly.
- **Every reversal left compatibility code.** Unkeyed edges, `handle` ports on old component versions, pre-0036 Core ids and legacy storage migration are still handled at runtime. This is the clearest place to simplify next.

## By the numbers

- **36 decisions in six weeks**: 8 on the first day, 12 on 15 November, and 4 on 23 November.
- **Superseded**: ADRs 0003 and 0007 in full, and 0008 and 0027 in part. ADR 0028's Function cut-off was reversed by 0034.
- **About 270 commits** from 17 October to 30 November.
- **About 22,000 lines** of JavaScript in the server, client and core, plus about 14,000 in components and about 20,000 in tests.
