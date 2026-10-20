// Focus: which nodes show, judged by how they connect to the selection. The view-mode axis that
// ↑/↓ moves, beside the view level. Part of view state, never the Document. DOM-free.

export const FOCUS = [
	"all", // 0
	"linked", // 1: connected to the selection, directly or not
	"neighbours", // 2: connected to it directly
	"selected", // 3
];
export const NO_FOCUS = 0;

// The ids that stay visible at `focus`, or null when nothing is hidden (focus 0, or no selection).
// Connections count both ways, upstream and downstream.
export function focusSet(document, selection, focus = NO_FOCUS) {
	const selected = selection.filter((id) => id in document.nodes);
	if (focus === NO_FOCUS || selected.length === 0) return null;
	const edges = Object.values(document.edges ?? {}).filter((edge) => edge.from.node in document.nodes && edge.to.node in document.nodes);
	const upstream = (id) => edges.filter((edge) => edge.to.node === id).map((edge) => edge.from.node);
	const downstream = (id) => edges.filter((edge) => edge.from.node === id).map((edge) => edge.to.node);
	const visible = new Set(selected);
	if (focus >= 3) return visible;
	if (focus === 2) {
		for (const id of selected) for (const other of [...upstream(id), ...downstream(id)]) visible.add(other);
		return visible;
	}
	// Walks out from the selection upstream, then downstream, each along its own direction, so a shared
	// input's other outputs aren't pulled in.
	const walk = (next) => {
		const queue = [...selected];
		const seen = new Set(selected);
		while (queue.length) for (const other of next(queue.shift())) if (!seen.has(other)) seen.add(other), visible.add(other), queue.push(other);
	};
	walk(upstream);
	walk(downstream);
	return visible;
}
