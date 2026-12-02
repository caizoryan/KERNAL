# 04: Content-addressed component versions, VFS Library DO, and Trust

**What to build:** Implement immutable component version storage in R2 (`LibraryObject` DO + versions service) where every component is named `owner/name`, Core version IDs are content hashes of their files from byte 1 (ADR 0036 without backfill sweeps), and each published Version record stores its `{ schema, inputs, outputs, handles, time }` manifest metadata (eliminating `acorn` AST parsing and 422 round-trips). Support Library draft file operations, creating versions when a Document takes a component, updating a Document along its version tree, and per-Account Trust gating (ADR 0023) stored in unified D1.

**Blocked by:** 01: Worktree scaffold, zero-build vendors, and Worker bindings, 03: Automerge document engine, DocumentObject DO, and live WebSocket room

**Status:** done

- [x] Core components publish on startup/deploy with file-hash version IDs so independent local and cloud servers compute identical IDs for identical files
- [x] Immutable Version records persist component manifest metadata (`schema`, `inputs`, `outputs`, `handles`, `time`) and serve files cleanly at `/versions/<id>/...` with shared runtime imports resolved via import map
- [x] `LibraryObject` DO exposes typed Workers RPC for VFS draft file operations (`ls`, `find`, `read`, `write`, `mkdir`, `cp`, `mv`, `rm`), Duplicate, and Zip download, creating immutable versions when a Document adds or updates a component
- [x] Trust records live in D1 for both local and cloud modes; untrusted third-party component versions in an opened Document are gated behind a prompt until trusted

## Comments

Built `server/versions.js` (R2: `files/<hash>`, `versions/<id>` records, `children/<parent>/<id>` markers, `heads/core`), `server/library-object.js` (Drafts in DO SQLite, typed RPC), `server/zip.js`, `engine/component-manifest.js` (`manifestOf`, `checkManifest`), `scripts/core-manifest.js` (writes `server/core-bundle.json`, run by `npm start`; committed as `{}` until ticket 07 adds `components/core/`), routes in `server/index.js`. Tests: `test/server/versions.test.js`, `test/engine/component-manifest.test.js`, `test/worker/library.test.js`. Also: an empty Document now starts with `components: {}`.

Decisions. Version id = SHA-256 of `[name, sorted [path, fileHash] pairs]` (no parent/author), so the same files as the same component give the same id everywhere, while the same files under another name are a separate version (no one can take over a name or poison `core/<name>` by publishing its files first; `publish` refuses a recorded name mismatch). Records live in R2 beside the files (immutable, same in local and cloud, no D1 write per publish). Trust follows the owner of the record's `name` ("core", the Account itself, or a row in D1 `trust`). Library DO is named by the Account's name, which is the owner of its components (ticket 12 must keep `account.name` a valid `owner` segment). Version files are public at `/versions/<id>/<path>` (immutable cache, `nosniff`, CSP sandbox); file paths are the Draft's (`<name>.js`, `<name>.svg`, ...). Core publishes lazily once per isolate (`ensureCore`), a no-op when R2 already holds it. Importing component modules under Node (core-manifest) needs `@lp/sdk` etc. to resolve: ticket 07 must handle that.

API for ticket 05 (all JSON, signed in):
- `GET /api/library/{ls?path, find?pattern&path, read?path, zip?path}`; `POST /api/library/{write{path,text}, mkdir{path}, cp{from,to}, mv{from,to}, rm{path}, duplicate{source,name}, publish{name,manifest}}`; replies `{ result }`. Paths `owner/name/rel`, `owner/name@<id>/rel`, `core/name/rel`.
- `POST /api/documents/:id/components {name, version?, manifest?}` (edit): pins `version`, or publishes the Draft with `manifest` then pins; one undoable Transaction. Update = same call with a newer `version`.
- `GET /api/documents/:id/components` -> `{components:[{name,version,owner,manifest,trusted}]}`; gate on `trusted:false`.
- `GET /api/documents/:id/components/:owner/:name/versions` -> `{held, descendants}`.
- `GET/POST /api/trust {account}`, `DELETE /api/trust/:account`.
Not done: Core from files in `components/core/` (none exist yet; tested with fixtures).

Review fixes: files are bytes (binary icons/fonts/images; `write` takes `{path,text}` or `{path,base64}`, `read` returns `{text}` or `{base64}`); limits in bytes (1 MB/file, 200 files/component, 20 MB/Library, 64 KB manifest); `Object.hasOwn` wherever a user string indexes an object; `cp` onto an existing folder or component fails; glob is a non-backtracking matcher; Core publish is memoised per isolate, retried after 30 s on failure (logged, never fails other routes), and `heads/core` is replaced by compare-and-set. `/versions/<id>/...` stays public by design (ids are content hashes; published code is not secret).
