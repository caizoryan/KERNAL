# 04: Board editing and view state

**What to build:** Build graphs by hand on the Board: pan and zoom, add a node from the list of available components, draw and delete edges, multi-select, copy, paste, delete and group nodes. Pan, zoom, selection and open panels are view state, sent to the server per viewer, never part of the Document and never undoable.

**Blocked by:** 01 (Tracer bullet: one Document end to end)

**Status:** ready-for-agent

- [ ] The Board pans and zooms
- [ ] A node can be added from a list of loaded components
- [ ] Edges are drawn from an output to an input and can be deleted
- [ ] Multiple nodes can be selected and moved, copied, pasted, deleted and grouped, each as one transaction
- [ ] View state is sent to the server per viewer and restored on reload; it never appears in the Document or the log
