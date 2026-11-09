# 04: An optimistic Document module under the channel

**What to build:** `app/channel.js` mixes the websocket with the rule for what a viewer sees: the server-confirmed Document, with this tab's pending Transactions on top, and the gesture's preview on top of that. It has no tests. `show()` (`app/channel.js:39`) re-applies every pending Transaction plus the preview from the confirmed Document on every mouse move, and when the server echoes a Transaction the tab swaps in an equal Document under new identities (the release hitch, perf audit finding 9). Move the confirmed / pending / preview rule into its own module with no socket and no DOM, and make `channel.js` the websocket adapter over it. Spec: `.scratch/overhaul/spec.md` (Phase 1).

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] The module can be driven in a Node test with no websocket: confirm a Document, add a pending Transaction, preview, receive an echo, receive a rejection, receive another author's Transaction
- [ ] A preview costs one apply on top of a cached base (confirmed plus pending), not a re-apply of everything
- [ ] When the server echoes this tab's oldest pending Transaction and nothing else arrived in between, the shown Document keeps its identity and nothing is republished
- [ ] Another author's Transaction arriving while this tab has pending ones rebases them on top, in the server's order (as today)
- [ ] A pending Transaction that no longer applies after a rebase is dropped from what is shown without throwing (as today)
- [ ] A rejection removes the pending Transaction and undoes a rename's move of the View state (as today)
- [ ] `preview(null)` and `transact` both end the gesture's preview
- [ ] `channel.js` keeps its exported interface (`document`, `preview`, `transact`, `undo`, `redo`, `view`, `setView`, `waitForPosition`, `onRequest`), so `app/main.js` and the Board are unchanged
- [ ] Checked by hand with two tabs on one Document: edits from each show in the other, and undo from either works

## Comments
