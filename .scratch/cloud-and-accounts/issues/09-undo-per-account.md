# 09: Undo per Account

**What to build:** ⌘Z takes back your Account's latest not-yet-undone Transaction, ordered by time, from any of your tabs or agents (and, later, your Local server); ⌘⇧Z redoes. An undo leaves out every Operation whose field another Account has changed since, so it never destroys someone else's later work. Spec: `.scratch/cloud-and-accounts/spec.md` (The Document room); ADR 0021.

**Blocked by:** 05, 07

**Status:** ready-for-agent

- [ ] Room test: two Accounts editing; each one's undo reverts only their own latest Transaction
- [ ] Room test: a tab and an agent of one Account share one undo order
- [ ] Room test: undoing a change to a field another Account has changed since keeps their value, and still reverts the rest
- [ ] Room test: after a merge, undo takes back the Account's most recent change by time
- [ ] Redo re-applies what was undone
- [ ] Checked by hand: two Accounts in two browsers, each undoing only their own edits
