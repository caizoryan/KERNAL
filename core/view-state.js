// View state helpers (ADR 0002), DOM-free: the parts of a viewer's View state that follow what happens
// to the Document. Used by the browser (app/channel.js) and the server (server/view-states.js).

// A viewer's View state after a node was renamed: its selection, pinned nodes, Spotlight and
// per-node settings follow the node. Anything not mentioning the old id is returned as it was.
export function renameInView(view, from, to) {
	const rekey = (map) => (map && from in map ? Object.fromEntries(Object.entries(map).map(([key, value]) => [key === from ? to : key, value])) : map);
	const next = { ...view };
	if (view?.selection?.nodes) next.selection = { ...view.selection, nodes: view.selection.nodes.map((node) => (node === from ? to : node)) };
	if (view?.pinned) next.pinned = rekey(view.pinned);
	if (view?.nodes) next.nodes = rekey(view.nodes);
	if (view?.spotlight === from) next.spotlight = to;
	return next;
}
