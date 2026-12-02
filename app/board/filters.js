// Which nodes the View state shows and which stand out: Tune mode and the framesOnly and focus filters, and a Spotlight's
// upstream. Pure; used by app/board.js. The focus filter has nothing to focus on without a selection, so it then shows everything.

import { expressionReferences, isExpressionSource } from "../../engine/index.js";

const FRAME = "core/frame";

// The Document's edges as adjacency, built once per change of edges: { up: Map(node -> its sources), down: Map(node -> its targets) }.
// A Wire's source is its node; an Expression's are the nodes it refers to.
export function linksOf(edges = {}) {
	const up = new Map();
	const down = new Map();
	const add = (map, key, value) => map.set(key, [...(map.get(key) ?? []), value]);
	for (const edge of Object.values(edges)) {
		const sources = isExpressionSource(edge.from) ? expressionReferences(edge.from.expression).map((ref) => ref.node) : [edge.from?.node];
		for (const source of sources) (add(up, edge.to.node, source), add(down, source, edge.to.node));
	}
	return { up, down };
}

// The nodes reachable from `start` along `map` (up or down), `start` included.
function reach(map, start) {
	const seen = new Set(start);
	const queue = [...start];
	for (let i = 0; i < queue.length; i++) {
		for (const next of map.get(queue[i]) ?? []) if (!seen.has(next)) (seen.add(next), queue.push(next));
	}
	return seen;
}

// The ids shown under the View state's mode and filters. Tune shows only Frames, as v1 did.
export function visibleNodes(document, { mode, filters, selection }, links = linksOf(document.edges)) {
	const nodes = document.nodes ?? {};
	let ids = Object.keys(nodes);
	if (filters.framesOnly || mode === "tune") ids = ids.filter((id) => nodes[id].component === FRAME);
	const selected = selection.nodes.filter((id) => Object.hasOwn(nodes, id));
	const { focus } = filters;
	if (focus === "all" || selected.length === 0) return new Set(ids);
	const near = new Set(selected);
	let focused = near;
	if (focus === "neighbours") focused = new Set(selected.flatMap((id) => [id, ...(links.up.get(id) ?? []), ...(links.down.get(id) ?? [])]));
	if (focus === "linked") focused = new Set([...reach(links.up, selected), ...reach(links.down, selected)]);
	return new Set(ids.filter((id) => focused.has(id)));
}

// The Spotlight node and everything it depends on: what stays at full strength while the rest dims. Null without a Spotlight.
export function spotlightSet(document, spotlight, links = linksOf(document.edges)) {
	if (!spotlight || !Object.hasOwn(document.nodes, spotlight)) return null;
	return reach(links.up, [spotlight]);
}
