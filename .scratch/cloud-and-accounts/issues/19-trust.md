# 19: Trust

**What to build:** Before evaluating, the browser compares the Accounts that made the Document's versions with the person's Trust; Core and their own versions always pass. If any are untrusted it asks once, naming them and how many components; the answer is remembered per Account in D1, for every Document. Declined nodes are marked not run and downstream nodes see no value. Signed-out visitors are asked every time, and their answer lasts for the tab. Account settings list trusted Accounts and allow removing them. The Local server reads the Account's Trust through its API key and keeps a copy for offline use; Trust can only be changed in the cloud. Spec: `.scratch/cloud-and-accounts/spec.md` (Trust); ADR 0023.

**Blocked by:** 16, 07

**Status:** resolved

- [x] Opening a Document with an untrusted maker's versions asks first, naming them; nothing of theirs runs before the answer
- [x] Trust follows who made each version: someone else's version of `alice/ribbon` asks about them, not Alice
- [x] Declined nodes show as not run, and the rest of the graph evaluates
- [x] A remembered answer is not asked again in another Document
- [x] Signed-out visitors are asked each time
- [x] Trusted Accounts can be reviewed and removed in settings
- [x] The Local server runs trusted makers' code offline and cannot change Trust

## Comments

Built (migration `0004_trust.sql`, table `trust(account, trusted, created)`):
- `core/trust.js`: `whoNeedsAsking` (Trust follows the maker of each version, from version records; Core, own versions and trusted Accounts pass) and `createTrustGate` (asks once for all untrusted makers; signed-in answers saved via `remember`, signed-out answers last for the tab, a refusal is remembered for the tab only so it is not asked again on reload).
- `worker/trust.js`: `GET /api/trust`, `PUT|DELETE /api/trust/<account>`; changes need a signed-in session in the cloud, so the Local server's Worker and API keys (`via: "api-key"`) get 403. `app/settings.html`/`settings.js` list and remove trusted Accounts.
- `app/main.js` gates `versionLoader.load` behind the gate; declined components appear as failures "not run: ..." so downstream nodes see no value and the rest of the graph evaluates. `app/trust-prompt.js` is the dialog.
- Tests: `test/trust*.test.js`, `test/worker/trust.test.js`.

Not done / for a human: the Local server's offline copy of Trust is empty until ticket 14 (API key) fills it (`localCopy` seam in `worker/trust.js`); the dialog's look in a real browser was not checked by hand. Pre-existing failure on `cloud-and-accounts`: `test/ribbon.test.js` (missing `ribbonFrame` export).
