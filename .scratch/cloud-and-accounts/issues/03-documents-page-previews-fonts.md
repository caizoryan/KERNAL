# 03: Documents page, previews and fonts in the Worker

**What to build:** Bring the Documents page to the Worker: list Documents with their dates and previews, create a Document (given a random id), rename one (a label, which may repeat). Previews are stored in R2 by Document id. The font picker reads a fixed, prebaked list of fonts whose licences allow serving them, served from R2, instead of the machine's installed fonts. Spec: `.scratch/cloud-and-accounts/spec.md` (Runtime and routing).

**Blocked by:** 02

**Status:** resolved

- [x] The Documents page under `wrangler dev` lists, creates and opens Documents by id
- [x] Renaming a Document changes its label only; its URL keeps working, and two Documents may share a name
- [x] Saving a preview stores it in R2 and the Documents page shows it
- [x] The font picker offers the prebaked list, and those fonts load in Frames
- [x] A Miniflare test covers create, list and rename

## Comments

- Everything is checked over HTTP and in `test/worker/documents.test.js` (wrangler's test harness): create, list, rename (labels may repeat; the id URL is unchanged), previews in R2 (PNG only, Document must exist), `updated` moving after an edit, the fonts, and `/` serving the page. Not checked in a real browser (no browser available to the agent): the Documents page itself under `npm run worker` (cards, the rename button and its `prompt`, create-then-open, previews appearing), the same page against `npm start`, and the font picker listing and rendering the served fonts in a Frame.
- Run: `npm run worker` now seeds the local font bucket first (`scripts/seed-fonts.js .local-state`), then starts `wrangler dev`. Open `http://localhost:8787/`.
- Where Document metadata lives: a second Durable Object, `DocumentIndex` (`worker/document-index.js`, one SQLite table `documents(id, name, created, updated)`), because the Worker cannot list Durable Objects. The Worker touches it only through `create / list / has / rename / touch`, in `worker/documents-page.js`; ticket 07 replaces the class with a D1 `documents` table (add `owner`) behind those same five calls. The Document room reports a change by calling `touch` from its snapshot alarm, so `updated` lags an edit by up to 10 s. Documents created before this ticket (in an old `.local-state`) are not in the index and do not appear in the list; they still open by id.
- API: `POST /api/documents {name?}` -> 201 `{id}` (default name "Untitled"); `GET /api/documents/details` -> `[{id, name, created, updated}]`; `PATCH /api/documents/<id> {name}`; `GET/POST /api/documents/<id>/preview`. The Node server's shapes are unchanged. The Documents page works against both: an entry with `id` is addressed by it and gets a rename button; the Node server's entries are addressed by name. The page's name `pattern` was dropped (Node answers a bad name with a 400 the page already shows).
- Previews: R2 bucket binding `PREVIEWS`, key = Document id. Fonts: R2 binding `FONTS` holding the font files and `manifest.json`; `/api/fonts` (family names, as before), `/fonts.css` (an `@font-face` per listed file; `app/index.html` links it; the Node server answers with empty CSS) and `/fonts/<file>` (only listed files). The prebaked list lives in `fonts/` (`fonts.json`, the files, one OFL text each). Local bucket names in `wrangler.jsonc` are `local-publisher-previews` and `local-publisher-fonts`; deploying (ticket 08) must create them and seed the fonts bucket the same way.
- Not done: screenshots and exports (`app/screenshot.js`) still embed only Hermit, so served fonts do not appear in an exported image or a preview PNG taken from the Board; Node-server tests for `/fonts.css` were not added.
- Proposed font list for your review (all SIL Open Font License 1.1; texts in `fonts/OFL-*.txt`): Hermit Light (already in the repo as `app/font.otf`, Pablo Caro), Inter (variable, The Inter Project Authors), Lora (variable, Cyreal), JetBrains Mono (variable, JetBrains), Space Grotesk (variable, Florian Karsten). Inter, Lora, JetBrains Mono and Space Grotesk were downloaded from the official `google/fonts` repository (`ofl/` directory). Hermit is the only face already in the repo that may be served: `cera-variable-demo.woff2` is a demo licence, so it is not served. Add or swap by editing `fonts/fonts.json` and the files. No italics were added.
