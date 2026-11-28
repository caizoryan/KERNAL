# 07: Arrangement kept per Account

**What to build:** A person's Radial menu arrangement is kept per Account and used in every Document. The Worker stores it as it stores Trust, with an API to read it, write it and reset it; reading with nothing stored returns the default. API keys may use the API, so agents can rearrange it. The Local server syncs it with the rest of the Account and, unlike Trust, may write it too; the last write wins. The Radial menu reads the person's arrangement instead of the default. Account settings shows the arrangement read-only, with a Reset to default button. A component newly added to the Library joins no Ring; it stays reachable through More. See `.scratch/radial-menu/spec.md` (Solution 8; Stored per Account; Editing in v1; Further Notes on the assumed Local server writes).

**Blocked by:** 03 (Nested Rings and the default arrangement).

**Status:** ready-for-human (implemented, awaiting review)

- [x] With nothing stored, the API returns the default and the menu shows it
- [x] Writing an arrangement through the API changes the menu in every Document for that Account
- [x] Reset to default in Account settings restores the default
- [x] An API key can read and write the arrangement
- [x] The arrangement reaches the Local server and works offline; a change made there reaches the cloud
- [x] Adding a component to the Library adds no wedge to any Ring
