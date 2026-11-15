# 16: Core as Component versions; Documents hold their versions

**What to build:** A node's `component` becomes an `owner/name`. A Document gains a section mapping each `owner/name` it uses to the Component version it holds; adding, updating and swapping are ordinary Transactions on it. A Component version is immutable (id, parent, who made it, when, its files), stored once in R2 by content hash, never deleted. Core components stay in the repo: a deploy (and `wrangler dev` start) turns each changed one into a new `core/…` version whose parent is the previous one. Browsers load component modules by version id, so module URLs never change and are cached; this replaces the generation-based reload path. New Documents use Core versions. Spec: `.scratch/cloud-and-accounts/spec.md` (Components, Libraries and versions); ADRs 0018, 0019, 0024.

**Blocked by:** 05

**Status:** resolved

- [x] Placing a node records its component's `owner/name` and the version the Document holds
- [x] A Document keeps evaluating with its held version after Core changes
- [x] Changing a Core component and restarting makes a new version whose parent is the previous one; an unchanged one makes none
- [x] The same file content is stored once, however many versions and Documents hold it
- [x] Component modules load from version URLs and are cached
- [x] Room tests: adding and swapping a version are Transactions and undo

## Comments

- Platform-free: `core/component-versions.js` (the Document's `components` section: `holdComponent`, `withHeldComponents`, `findComponent`, `isCore`), `library/version-store.js` (versions and Core publishing over a blob seam; `library/memory-blobs.js` for tests), `app/versioned-components.js` (browser loader by version URL). Worker: `worker/component-versions.js` (routes, publish at first request), `worker/r2-blobs.js` (R2 behind the seam; binding `COMPONENT_FILES`, local under wrangler). `server/core-files.js` reads the repo's components; `scripts/component-manifest.js` writes them to `worker/generated/core-files.json`.
- Storage keys: `files/<sha256>` (text once), `versions/<id>` (record), `heads/core/<name>` and `heads/core` (newest Core ids, with a bundle hash so an unchanged start does nothing). A version id is a hash of component, parent, author and file hashes (not time), so two servers publishing the same Core agree.
- Routes: `/api/component-versions`, `/api/versions/<id>`, `/modules/<id>/components/<path>` (immutable cache). Anything else under `/modules/<id>/` falls through to the app's own file, uncached. The `/modules/<generation>/` route is gone from the Worker (the Node server keeps it).
- Version file paths mirror the repo's `components/` layout (`add/add.js`, `clamp.js`) because modules import `../../core/...` by depth. Cross-component helper folders (`shader/`, `lens-blur/`, `preview/`, `icons/`) are NOT in any version: they come from the app, so a change to one changes every Document that holds a component importing it. Ticket 21 decides the Core split and must settle this.
- New Documents in the Worker start with `components: {}`; the Node server's Documents have no section and bare names, unchanged. A tab placing a node holds the newest Core version in the same Transaction (`app/main.js` wraps `transact`); an agent's `apply` does the same in the Document object.
- Not done here: Drafts and reloading a Document onto new versions (17), the version tree and update offers (18), Trust (19). In the Worker the browser's `reload_components` only refreshes what is on offer and what the Document holds; it does not update the Document.
- Needs a browser (none was driven): a Board under `npm run worker` placing a node (the Document gets `components`), swap/undo of the section reloading modules, icons from version URLs, a Document holding an older version after editing a component and restarting, and the Node server's Board still loading bare components.
