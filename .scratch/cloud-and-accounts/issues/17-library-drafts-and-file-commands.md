# 17: The Library: Drafts, file commands, reload makes versions

**What to build:** Add the **Library** module, platform-free, wrapped by a Durable Object per Account. Each component in a Library has a Draft (its files as they are now) and the versions the Account knows. Agents and people use list, find, read, write, make folder, copy, move and remove over `owner/name/…` paths; earlier versions are read-only and Drafts writable. Every Library includes Core. Reloading components for a Document turns each changed Draft of a component it uses into one new version and updates the Document to it; adding a component from the Library to a Document does the same for that one. A person can download a component folder. Spec: `.scratch/cloud-and-accounts/spec.md` (Components, Libraries and versions); ADRs 0017, 0019.

**Blocked by:** 16, 04

**Status:** resolved

- [x] Library tests: each file command over Drafts; versions are read-only
- [x] Library tests: several writes then a reload make exactly one version; an unchanged Draft makes none
- [x] The agent tools and MCP offer the file commands and reload components for a Document
- [x] An agent writes a new component, reloads, and the person sees it on their Board
- [x] A new Account's Library lists Core
- [x] Downloading a component folder gives its Draft's files

## Comments

- Platform-free: `library/library.js` (`createLibrary({ account, storage, versions, core })`: ls, find, read, write, mkdir, cp, mv, rm, take, versions, reload, download), `library/zip.js` (stored zip for downloads). Worker: `worker/library-object.js` (Durable Object per Account, `libraryFor(env, account)`, `GET /api/library/<owner>/<name>/download`), binding `LIBRARY`, migration v3. Until 07 the Account is `LOCAL_ACCOUNT` ("aaryan") in `worker/library-object.js`; it is a parameter everywhere else.
- Paths: `owner/name/<file in the component folder>` for the Draft, `owner/name@<version id>/…` read-only, `core/…` read-only (its newest version). Draft paths are relative to the component folder; a version is laid out as `components/` is (`name.js` when the Draft is exactly that one file, else `name/…`), so a component that grows a second file moves a level deeper (imports `../../core`). Helper folders belong to no version; the Library does nothing special for them, so either answer to the open question fits (versions mirror `components/`).
- Reload: takes the Drafts of every owned component the Document holds or places nodes of; a changed Draft makes one version, an unchanged one none. The Document moves to the Draft's newest version only if it descends from the held one (else skipped, reason given: a sibling is a deliberate swap, 18). Core is left alone. Applied as one Transaction "reload components" (undoable). Agent tools: `list_files find_files read_file write_file make_folder copy_file move_file remove_file`; `reload_components` does this when a Library is present (Worker only; the Node server and its MCP list are unchanged).
- Not done: the version tree, add (bring a component in from a Document), duplicate prompts (18), Trust (19), Library sync (20). `cp` of a whole component to a new name is the working Duplicate; a removed component loses its Library version list (versions stay in the store). Needs a browser: a Board under `npm run worker` showing a node of an agent-written component after reload (and after undo), and any download link in the UI (none added; the route exists).
- After merging 07 (accounts) and 06 (sync): the Library is keyed by the signed-in Account (`libraryFor(env, account)`, local mode account `me`), `/api/library/.../download` needs an Account (re-wired in `worker/index.js` after the merge dropped it), and the Worker tests use `me/…` paths. `test/ribbon.test.js` fails on the integration branch itself (missing `ribbonFrame` export), unrelated.
