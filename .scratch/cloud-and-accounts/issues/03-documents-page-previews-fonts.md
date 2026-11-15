# 03: Documents page, previews and fonts in the Worker

**What to build:** Bring the Documents page to the Worker: list Documents with their dates and previews, create a Document (given a random id), rename one (a label, which may repeat). Previews are stored in R2 by Document id. The font picker reads a fixed, prebaked list of fonts whose licences allow serving them, served from R2, instead of the machine's installed fonts. Spec: `.scratch/cloud-and-accounts/spec.md` (Runtime and routing).

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] The Documents page under `wrangler dev` lists, creates and opens Documents by id
- [ ] Renaming a Document changes its label only; its URL keeps working, and two Documents may share a name
- [ ] Saving a preview stores it in R2 and the Documents page shows it
- [ ] The font picker offers the prebaked list, and those fonts load in Frames
- [ ] A Miniflare test covers create, list and rename
