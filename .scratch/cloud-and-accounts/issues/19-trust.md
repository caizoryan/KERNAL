# 19: Trust

**What to build:** Before evaluating, the browser compares the Accounts that made the Document's versions with the person's Trust; Core and their own versions always pass. If any are untrusted it asks once, naming them and how many components; the answer is remembered per Account in D1, for every Document. Declined nodes are marked not run and downstream nodes see no value. Signed-out visitors are asked every time, and their answer lasts for the tab. Account settings list trusted Accounts and allow removing them. The Local server reads the Account's Trust through its API key and keeps a copy for offline use; Trust can only be changed in the cloud. Spec: `.scratch/cloud-and-accounts/spec.md` (Trust); ADR 0023.

**Blocked by:** 16, 07

**Status:** ready-for-agent

- [ ] Opening a Document with an untrusted maker's versions asks first, naming them; nothing of theirs runs before the answer
- [ ] Trust follows who made each version: someone else's version of `alice/ribbon` asks about them, not Alice
- [ ] Declined nodes show as not run, and the rest of the graph evaluates
- [ ] A remembered answer is not asked again in another Document
- [ ] Signed-out visitors are asked each time
- [ ] Trusted Accounts can be reviewed and removed in settings
- [ ] The Local server runs trusted makers' code offline and cannot change Trust
