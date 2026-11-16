# 18: Version tree: add, Duplicate, update prompts, swap

**What to build:** Add a component from a Document shared with you to your Library, keeping its `owner/name`; Duplicate one into a new component under your own username. Versions record who made them and when, and are labelled that way. When an editor opens a Document and their Library holds a version descending from one the Document holds, the Document offers to update it; "not now" is remembered per Document. People with view are never offered updates. A Document can be swapped deliberately to a sibling version. Spec: `.scratch/cloud-and-accounts/spec.md` (Components, Libraries and versions); ADR 0019.

**Blocked by:** 17, 10

**Status:** resolved

- [x] Library tests: descendants and siblings in the version tree; add keeps `owner/name`; Duplicate makes a new name with no link back
- [x] An editor is offered an update only for descending versions, and "not now" stops the offer for that Document
- [x] Someone with view is never offered updates
- [x] Updating and swapping are undoable Transactions
- [x] Two Accounts each making a version of the same component get siblings, and neither is offered the other's as an update

## Comments

- Library (`library/library.js`, tests in `test/library.test.js`): `add(component, version)` (keeps `owner/name`, starts the Draft at that version's files, records the version and its ancestors, so the Account can make versions authored by itself), `duplicate("owner/name[@id]", name)` (new `<account>/<name>`, no versions, no parent, so never offered anything from the original; a version held by a Document can be duplicated without adding it first), `relatives`/`descendants`/`siblings(component, id)` (over the versions the Library knows: taken or added, plus their ancestors; Core's chain too), `offers(document, { id, canEdit })`, `notNow(id, components)`, `update`/`swap(document, component, to)` (return the Operations; update only to a descendant, swap to any other known version).
- Offers: the newest descendant of the held version known to this Library, per held component. `canEdit` false (view, link-view) gives nothing. "Not now" is stored in the Library (per Account, per Document id, per component; the spec's D1 "not now" table was not needed) and stops that component's offers for that Document for good; a deliberate swap still works. Core is offered like any component (spec 57). A Document holding a version this Library never knew is offered nothing (a sibling's version is never mistaken for an ancestor).
- Worker: `worker/version-tree.js` (routes below, hooked once in `worker/index.js`); Library commands added to `worker/library-object.js`. `POST /api/library/add|duplicate {document, component[, name]}` (needs view; uses the version the Document holds), `GET /api/documents/<id>/component-offers`, `POST .../component-offers/not-now`, `GET .../components/<owner>/<name>/versions`, `POST .../components/<owner>/<name> {version, mode: "update"|"swap"}` (needs edit; applied to the Document as one Transaction named "update <c>"/"swap <c>", authored by the Account, so undo reverts it). `test/worker/version-tree.test.js` runs three Accounts (Owner, edit, view) through add, offers, not now, update + undo, swap, Duplicate.
- Browser: `app/update-offers.js` (panel top centre with Update and Not now, under the Worker only; `app/version-label.js` names a version "who, date") mounted in `app/main.js`; style in `app/style.css`. NOT driven in a browser. Not built: a UI for add, Duplicate and swap (the routes exist) and a browsing UI for the tree (out of scope per the spec).
- Local mode caveat: the route applies the update authored by the local Account's username, while a tab's own undo reverts the tab's author, so in local mode undoing an update from the tab may not revert it (cloud is right, ADR 0021). Shared files touched: `app/main.js`, `app/style.css`, `worker/index.js` (a route hook and two NEEDS_ACCOUNT paths). No migration; no Durable Object tag.
