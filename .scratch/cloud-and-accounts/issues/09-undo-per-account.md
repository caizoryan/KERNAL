# 09: Undo per Account

**What to build:** ⌘Z takes back your Account's latest not-yet-undone Transaction, ordered by time, from any of your tabs or agents (and, later, your Local server); ⌘⇧Z redoes. An undo leaves out every Operation whose field another Account has changed since, so it never destroys someone else's later work. Spec: `.scratch/cloud-and-accounts/spec.md` (The Document room); ADR 0021.

**Blocked by:** 05, 07

**Status:** resolved (all but the by-hand check)

- [x] Room test: two Accounts editing; each one's undo reverts only their own latest Transaction
- [x] Room test: a tab and an agent of one Account share one undo order
- [x] Room test: undoing a change to a field another Account has changed since keeps their value, and still reverts the rest
- [x] Room test: after a merge, undo takes back the Account's most recent change by time
- [x] Redo re-applies what was undone
- [ ] Checked by hand: two Accounts in two browsers, each undoing only their own edits

## Comments

- Per-Account undo lives in the room (`room/document-room.js`): the room is made with `accounts: true` (the Worker passes it when `MODE=cloud`), and then keeps an undo and a redo stack per author, rebuilt from the Log in time order on load and after every merge, so a merge re-derives "most recent by time". Without `accounts` (Local server without sign-in) there is still one shared order, as before.
- Tab and agent share an order because the Worker authors both as the Account's username (already in ticket 07).
- An undo or redo keeps only the inverse Operations whose path is neither equal to, above nor below any Operation another author logged after the target Transaction, and that still apply; the rest are left out. A Transaction whose Operations are all left out still counts as undone.
- Tests: `test/undo-per-account.test.js`. Not checked by hand (two browsers, `npm run worker:cloud`): left for a human. Limit: array-index paths are compared literally, so a shifted index is not seen as a conflict.
