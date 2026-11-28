# 01: One command list with stable ids

**What to build:** A prefactor so the Radial menu and the command bar can share one Command list. Every Command gets a stable id: an Add's id is its component's `owner/name`, and each Action gets a short fixed id (connect, swap, spotlight, …). Switching to normal, view and tune becomes three Actions, so they appear in the command bar. An Add Command's run accepts an optional Board point; the command bar passes none and keeps placing in the middle of the view, after the existing rules (splice into selected edges, into a lone selected Frame, ⇧ for each/replace). The "Group selection" / "Ungroup selection" labels are renamed to say Cluster, matching the glossary. See `.scratch/radial-menu/spec.md` (Implementation Decisions: One command list, Mode Actions, Add takes a place).

**Blocked by:** None (can start immediately).

**Status:** ready-for-human (implemented, awaiting review)

- [x] Every Command on the list has an id; Add ids are `owner/name`, Action ids are short and fixed
- [x] The command bar lists Actions for normal, view and tune Mode, and running them switches Mode
- [x] An Add run with a Board point places the new node there; without one it lands in the middle of the view as today
- [x] Splicing into selected edges, adding into a lone selected Frame, and ⇧⏎ variants behave exactly as before
- [x] The Cluster Actions' labels say Cluster, not group
- [x] Existing command bar tests pass
