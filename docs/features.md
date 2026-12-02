# Features and capabilities

Everything Local Publisher does today, apart from the components themselves. Terms follow the [Glossary](../GLOSSARY.md). "⌘" means ⌘ or Ctrl throughout. Where a feature behaves differently in the cloud and on a Local server, the difference is noted.

## At a glance

| Area | What it gives you |
| --- | --- |
| The graph | Nodes, edges, References, Expressions, Variables, Functions, Ties and Containers in one Document |
| Evaluation | A pure, deterministic evaluator in the browser, one shared Clock, bitmaps kept in memory |
| The Board | An infinite workspace with three modes, view levels, Focus, pinning and a Spotlight |
| Frames and Handles | Live output you edit by hand: move, resize, rotate, enter groups, edit points, text and SVG |
| Inspector | Generated Controls for every input, with `@`, `#` and `=` sources |
| Commands | One command list reached by the command bar, the radial menu and keyboard shortcuts |
| History | Per-Account undo, a History slider, Restore, Branches, merges and Named versions |
| Components | A Library of versioned components in a virtual file system, with Trust before running others' code |
| Collaboration | Live edits, presence, cursors, following, Roles and link access |
| Local and cloud | The same Worker in both places; a Local server keeps an offline copy of your Account |
| Agents | An MCP server to read, edit, render and write components |
| Output | Canvas and SVG renderers; SVG, PNG, JPEG and MP4 export |

## The graph

### Documents

- A Document holds nodes, edges, Variables, Functions and the Component versions its nodes use.
- It is known by a random id. Its name is a label that can repeat and change.
- Each Document has its own URL, `/d/<id>`. Switching Documents is navigation, never a merge.
- `/new` creates a Document and opens it.

### Nodes

- A node is one instance of a component, with a position, a size and its own node data.
- A node's id is its name. It is unique in the Document and can be renamed. Renaming rewrites every edge, Reference and Expression that mentions it, and a rename can bring a broken Reference back to life.
- A node can be folded to its title bar, resized from its edges and corners, and pinned to the screen.
- **Pass through** (⌘-click the title) skips a node's transform and hands on what it receives.

### Edges

- An edge connects one node's output to another node's input.
- **Edge order** decides how a collecting input gathers values. Every other input takes the last value. Each edge carries an `order` key, so the order survives merges. Drag rows in the Inspector to reorder.
- A **Muted edge** stays in the Document, but evaluation treats it as no connection. Click the dot near the edge's end to toggle it.
- **Muted Handles**: the square beside that dot lets the value through but stops Handles and edits passing back upstream.
- An edge can be drawn as a full line or switched to a Reference.

### References, Field References and Expressions

- A **Reference** (`@node.output` or `@variable`) is an edge you pick from a search instead of drawing it. It is drawn faintly, and only while either end is selected.
- A Reference outlives its source. Deleting the source leaves the Reference broken, and it works again once that name exists.
- A **Field Reference** (`#node.field`) reads what a node received for a field, including fields the component doesn't output.
- An **Expression** is typed after `=`, as in `=@circle.x + 15`, `="Page " + @page.number` or `=mix(@a.colour, #fff, 0.5)`. It can use:
  - numbers, quoted text and colour literals;
  - `+ - * / % ^`;
  - `min max abs round floor ceil sqrt sin cos rgb hsl mix alpha` and `pi`.
- An Expression is parsed by the app's own parser, never `eval`. It fills number, string and colour inputs.
- An Expression is broken by bad syntax, a missing name, the wrong kind of result or a non-finite value. While broken, its input falls back to the node's own value and the marker on the Board turns red.

### Variables and Functions

- A **Variable** is a named, wireless connection. Every reader gets the value its writer receives.
- A **Function** is a named subgraph that can be called many times, each call with its own inputs, returning what its return node receives.
- Handles reach the Board through Function calls. Each call draws its own copy, and dragging any copy edits the shared body node.

### Ties and Containers

- A **Tie** is a point on the Board that edges run through, so bundles of edges read tidily.
  - ⌥-drag across edges ties them.
  - ⌥-drag onto a tie bar adds edges to that tie.
  - ⌥-click an edge where it meets a tie unties it.
  - A tie that loses its last edge is removed.
- A **Container** is a node (group, frame, columns, union, kaleidoscope…) drawn as a box that holds its members.
  - Dropping a node into a Container makes it a member and wires it in.
  - ⌘-drag takes a node out of a Container or moves it into another.
  - Containers nest. A node belongs to at most one Container.
  - Membership and wiring are separate facts.
  - An edge from a member into its own Container is drawn as a short **Stub**.
  - A Container's box can be collapsed.

## Evaluation and time

- Evaluation runs in the browser, never on the server, and its results are never saved.
- Each connected browser evaluates the same Document to the same result.
- A component is a schema, a pure transform and, optionally, a Display and Handles.
- **Resources** (a canvas, a GL context) are owned by the evaluator and disposed of when their node goes.
- **Bitmaps** stay in browser memory. They are drawn directly and encoded only when exported.
- Only nodes whose inputs changed are evaluated again.
- Nodes that are broken, erroring or not yet trusted show why, and nodes downstream of them receive nothing.
- **The Clock** is one animation-frame loop for the whole app, with time as an input any node can take.
  - Play, pause and scrub controls show seconds or frames.
  - In frames mode the Clock steps at a chosen fps (default 24) and plays slower rather than skipping frames.
  - MP4 export steps the Clock to exact times.
- **Keyframes**: tracks of keyframes with easing, including custom `linear(…)` curves. They're edited on a timeline:
  - Double-click a lane to add a key, or press "Key" to add one at the playhead.
  - Drag a key to change its time and value.
  - Click the ruler to seek.

## The Board

### Moving around

- Drag the background, or scroll with the wheel or two fingers, to pan.
- ⌘-wheel or pinch zooms about the pointer. ⌘= and ⌘- zoom about the middle. Zoom runs from 10% to 400%.
- A Document whose nodes are all off-screen opens at the node most recently added.
- A loading bar names each step while the Board opens.

### Selecting

- Click a title to select a node. ⇧-click adds or removes it.
- ⇧-drag the background to select everything in a region, including edges and ties.
- ⌘A selects every node that is shown.
- Click an edge or a tie bar to select it.
- Click empty background, or press Esc, to clear the selection.
- Click a reference marker (`@`, `#`, `=`) on a port to select and reveal its source.

### Making and changing

- Drag from an output to an input to connect them. Dropping on a node picks the input that fits best.
- Delete or ⌫ deletes the selection.
- ⌘C and ⌘V copy and paste nodes with their edges, References and ties. The clipboard is plain text, so paste works across Documents and tabs. Repeated pastes step down and to the right.
- ⌥-click a title duplicates the node with its connections. ⌥⌘-click duplicates it without them.
- ⌘G groups the selection into a new group. ⇧⌘G takes the selection out of its Container.
- ⌘I swaps two nodes: their places and the connections that fit.
- ⌘M merges the first selected node into the second, when both are the same component.
- ⇧C opens the **connect bar** for two nodes: pick outputs on the left and inputs on the right.
  - ⏎ makes a pair, ⌫ drops the last pair, ⌘⏎ makes them all and Esc closes.
- ⌥⌘C connects every output of the left node to the right node's input of the same name.
- Adding a component with edges selected splices it into those connections.
- ⇧ while adding a component replaces the selected nodes, keeping the connections that fit.
- ⏎ with only a Frame selected lists components that draw marks, and adds the one you pick wired into that Frame.
- Edges can be drawn as curves, right angles, lanes or angled lines.

### Modes, view levels and Focus

- **Modes**: normal (S), view (V) and tune (T). Esc leaves view or tune mode and keeps the selection. You can edit in every mode.
- **View level** controls how much of the Board shows. From most to least:
  - everything;
  - dim connections;
  - no port names;
  - no connections;
  - previews only;
  - Frames only;
  - Frame pictures only;
  - Frames laid out in a grid.
- **Focus** shows nodes by how they connect to the selection, upstream and downstream: all, linked, neighbours, or selected. It stays on until ⌘⌥⇧⏎ resets it.
- In view mode, ← and → change the level and ↑ and ↓ change the Focus. The dot grid at the bottom right sets both at once.
- In **tune mode** only Frames and pinned nodes show. Clicking a Frame spotlights it, and the **Outline** lists everything that feeds it.
  - Outline rows group by component or by steps from the Frame.
  - Rows sort by tunable fields, name or nearness.
  - Rows fold, and each node's Display shows under its row.
- **Pinned nodes** stay at a fixed place and size on screen whatever the pan and zoom.
- The **Spotlight** shows one Frame's picture behind the Board, pinned to the window (⇧F). Locked, clicks pass through it. Unlocked, its Handles work.

### Seeing others

- Presence shows everyone else in the Document, each with a colour.
- Their selections show as rings in that colour, and their pointers show as live cursors.
- Click a person to **follow** their pan and zoom. Click again, press Esc or move your own view to stop.

## Frames and editing by hand

### Frames

- A Frame shows the marks it receives, live, through the canvas or SVG renderer.
- Its settings are width, height, renderer, DPI (default 300), which packet it shows, and Handles on or off.
- Its own box resizes from its right and bottom edges.
- Export buttons save SVG, PNG or JPEG files at the Frame's DPI, drawn from the marks rather than the screen.

### Handles

- Selecting a node shows its Handles in every Frame its marks reach: box grips, a circle's radius, rotate dots, a group's scale and rotation.
- Handles travel along marks edges through effects, groups, Frames inside Frames, repeats, columns, kaleidoscopes and Function calls.
- A Handle drawn through a group is moved, turned and scaled with it, and its grips keep their usual size.
- A field that is wired is never edited by a Handle. Edits pass back up a wired value where the component allows it.
- **Entering a group**: double-click a selected group to select the child under the pointer. Esc steps back out.
- **Group move**: dragging one selected node moves every selected node that can move, as one edit. ⇧ locks to one axis.
- **Nudge**: the arrow keys move selected nodes by one point (ten with ⇧), and a run of presses is one edit. Sliders step their value instead.
- ⌥-click a Handle duplicates its node with its connections. ⌥⌘-click duplicates it without them.

### Point editing

- Double-click a path or polygon to edit its points. Esc leaves.
- Drag an anchor or a control point to move it. ⇧-click to select several, or drag a marquee.
- Click a segment to add a point. Delete or ⌫ removes the selected points.
- Double-click an anchor to switch it between corner and smooth. ⌥-drag from an anchor pulls out a control point. ⌥ breaks the mirror between a smooth anchor's control points.
- The arrow keys nudge the selected points (ten points with ⇧).
- P toggles the pen. Click adds an anchor, click-drag pulls a curve, and clicking the first anchor closes the shape.
- C closes the subpath at the selected anchor and O opens it.

### SVG editing

- A selected svg node has a box to move, scale and rotate.
- Double-click it to enter. You can then select, move, nudge and delete single elements, and P draws a new path.
- Double-click a path, polygon or polyline element to edit its points.
- Pasting new SVG text replaces the drawing. That is an import, so it discards hand edits.
- While the `svg` input is wired, the drawing can be looked at but not edited.

### Text editing

- Double-click a selected text node, or press ⏎, to edit it in place. What you see while editing is exactly what renders and exports.
- Caret movement:
  - The arrow keys, Home and End move the caret.
  - ⌥ or Ctrl with ← or → moves by word.
  - ⌘ with ← or → moves to the line's start or end, and ⌘ with ↑ or ↓ to the start or end of the text.
  - ⇧ with any of these extends the selection.
- Pointer: click places the caret, a double-click selects a word, a triple-click selects a paragraph, and dragging extends the selection.
- ⌘B makes text bold and ⌘I italic. ⌘Z undoes and ⇧⌘Z redoes inside the editor.
- IME composition, spellcheck, copy, cut and paste work, and copy and paste keep styles.
- Styled slices (**Runs**) can each set weight, italic, fill, font family, size and leading. Set them from the Inspector while text is selected.
- Esc or a click outside ends editing as one edit.
- Text that comes in through a wire can't be edited here. A note says where it comes from.

## Inspector

- The Inspector shows a row for every input of the selected nodes. Press I to show or hide it, and drag its edge to resize it.
- With several nodes selected, each field appears once per distinct value, and editing a row changes every node that holds that value.
- Sections fold, and the name row renames the node.
- **Controls** are generated from each field's kind:
  - number scrub (drag sideways: ⇧ ×10, ⌥ ×0.1) with steppers;
  - ranges and a 2D pad;
  - choices, text, lists and JSON;
  - colour, font and typography.
- **Colour picker**: saturation, hue and alpha, Hex/RGB/HSL entry, opacity, and an eyedropper where the browser has one. You can also type CSS gradients.
- **Font picker**: filters families, each shown in its own face, from the generic families, the page's fonts and the server's font list.
- **Typography group**: weight, size, line height, letter spacing, alignment and italic.
- **Sources** on each row:
  - `@` searches outputs and Variables.
  - `#` searches fields.
  - `=` starts an Expression, and `@` and `#` inside it insert References.
- A wired row shows its source as a chip:
  - Click the chip to reveal the source. ⌘-click it to pick another.
  - × removes the connection, and a toggle switches between a drawn edge and a Reference.

## Commands

All three ways of reaching Commands draw on one list, so they always agree on what a Command does and when it is available.

- **Command bar** (⌘K): type to find a component to add or an Action to run. ⏎ runs it, and ⇧⏎ runs its variant (replace, or one per connection).
- **Radial menu**: hold right-click or Q, move toward a wedge and release.
  - Its Rings nest. A Ring with more than eight entries ends in "More…".
  - Released without moving, it stays open for clicking.
  - Right-clicking something outside the selection selects it first.
  - The layout is kept per Account and can be reset to the default.
- **Actions**: modes, undo, redo, select all, clear selection, pin, unpin, spotlight, stop spotlight, group, ungroup, duplicate, swap, merge, connect, connect matching, delete, toggle Inspector and reset view.

## History

- **Undo** (⌘Z) and **redo** (⇧⌘Z) work on your Account's changes, from any of your tabs, agents or Local server. A field someone else changed since keeps their value.
- The **Log** records every Transaction with its author, so edits made by agents stand out. Recent work is grouped into chunks, which fold.
- The **History slider** shows the Document as it was after any Transaction. It moves only your view, and the Board is read-only while you look back.
  - ← and → step one entry. PageUp and PageDown jump between chunks.
  - "Go live" returns to the current Document.
- **Restore** makes the whole Document, or one node, as it was, as one new Transaction that you can undo. Restoring one node keeps the current component version and reports any fields it drops.
- **Branch from here** makes a new Document of your own from any point in the history. Branches form a tree, and the Branch picker and the Documents page show it.
- **Merge into original** and **Update from original** show a preview of the changes and conflicts before anything lands. You need edit access on the Document that receives the changes.
- **Named versions** mark positions on the slider. Anyone who can view sees them, and editors add and remove them.
- ⌘S asks the server to save a snapshot of the Document. It doesn't make a version.

## Components, the system

The components themselves are covered in [Components and reference ports](components.md). This section covers how they are kept, versioned and run.

- Components are folders of JS and SVG icon files, kept in a virtual file system and named `owner/name`.
- **Core** components ship with the app as `core/…`. Every Account includes and trusts them.
- Each Account has a **Library** of the components it made and the ones it added.
- A **Draft** holds a component's files, which you and your agents write freely. A **Component version** is made from the Draft when a Document takes it, so several writes become one version.
- Versions form a tree, labelled by who made them and when.
- **A Document holds the exact versions it uses**, so a shared Document never changes because its owner kept working elsewhere.
  - When your Library has a newer version descending from one a Document holds, an **update offer** appears with "Update" and "Not now". "Not now" is remembered.
  - A sibling version can be swapped in on purpose.
- **Add** brings someone else's component into your Library under its own name. **Duplicate** makes a new component of your own from it, which is never offered updates.
- Download any component as a zip.
- Reloading components picks up new Drafts without a build step.
- **Trust**: before running component versions made by someone else, the app asks. Until you agree, those nodes don't run. Trust is kept per Account, and in the cloud it is changed only while signed in.

## Accounts, sharing and pages

### Signing in and Accounts

- Sign in with an emailed link, GitHub or Google. There are no passwords.
- Choose a username once, at sign-up: lowercase letters, digits and hyphens. It never changes, and `core` is reserved.
- The **Account** page lists API keys, creates new ones (each shown once) and revokes them. It also shows the MCP address. An Account can hold up to 20 keys.
- The **Settings** page shows the Accounts you trust and the radial menu layout, with a reset.
- **Themes**: black, blue, green, mustard, sheet, tile, tile-dark, carbon and chalk. The choice is remembered per browser.

### Sharing

- Every Document has one **Owner**.
- **Roles**: view or edit. Anyone with edit can add people by username or email. Only the Owner changes or removes Roles.
- **Link access**: off, view or edit. Editing through a link needs a signed-in Account.
- **Hand over**: the Owner can make someone who already has edit the new Owner, and keeps edit themself.
- Removing someone's access closes their open tabs straight away. A change between view and edit takes effect live.
- A banner tells a viewer when they can only view, or need to sign in to edit.
- **API keys** can read and edit at their Account's Role. They can never share, change link access, change Trust, manage keys or delete.

### Documents page

- Search by words in the name, and sort by last updated, created or name.
- Each card shows a preview image, or a coloured mosaic until there is one. The camera button on the Board saves the current view as the preview.
- Owners can rename and delete, and editors can share.
- Deleted Documents go to the **Trash** and can be restored for 30 days.
- Cloud only: a "Shared with me" section.
- Branches nest under their Document behind a count.

## Local server and the cloud

- The same Worker runs in the cloud and on your machine (`npm start`), so the two can't drift apart.
- A **Local server** keeps an offline copy of your Account: every Document you own, every shared Document you've opened, your Library, your previews and your radial menu.
- It syncs through one of your API keys:
  - every minute when idle, more often while you work, and right away with "Sync now";
  - open Documents stay linked live.
- Edits made offline merge with the cloud's. Several people's edits merge the same way.
- A component file changed in both places keeps both, with the local text saved beside it as a **Conflict copy**.
- When the cloud refuses an offline copy (you lost edit access, or the Document was deleted), the copy is saved as a new Document of your own and the original is rebuilt from the cloud. Nothing is lost, and a notice tells you what happened.
- The Documents page on a Local server shows the sync state, any notices and a "Sync now" button.
- Core component versions with the same files have the same id everywhere, so Documents move between local and cloud without missing code.

## Agents

- An MCP server runs at `/mcp`, locally with no key and in the cloud with an API key.
- **Documents**: list, create, read (including at a past Log position), read the Log, apply Transactions, undo.
  - Transactions are either raw operations (`set`, `insert`, `remove`) or named edits: add, move, remove, connect, disconnect, add to or remove from a Container, resize, rename.
- **Seeing**: list viewers, read view state, read a node's outputs, take a screenshot of the view or a Frame, export a Frame as SVG, PNG or JPEG.
  - Rendering always goes through a browser tab open as the same Account, never through someone else's screen.
- **Component files**: list, find, read, write, make folders, copy, move and remove. Reloading components turns Drafts into versions and refreshes open tabs.
- An edit an agent makes lands live on everyone's Board and is undone like any other edit.
- The manual you're reading is served at `/docs` by the same Worker.
