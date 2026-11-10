// Memos between the Document signal and whatever reads it. The Document is one signal, so a plain
// `document().nodes[id]` re-runs its reader on every edit. Transactions share structure (ADR 0013), so an
// untouched node keeps its identity: a memo of `document().nodes[id]` stops there, and an id list keeps
// its identity until a member is added, removed or moved.
import { createMemo, createRoot, onCleanup } from "solid-js";
import { sameList } from "/core/stable-list.js";

const EMPTY = Object.freeze({});
const ids = { equals: sameList };

export function documentReaders(document) {
	const nodes = createMemo(() => document().nodes ?? EMPTY);
	const edges = createMemo(() => document().edges ?? EMPTY);
	const ties = createMemo(() => document().ties ?? EMPTY);
	const clusters = createMemo(() => document().clusters ?? EMPTY);
	const nodeIds = createMemo(() => Object.keys(nodes()), [], ids);
	const edgeIds = createMemo(() => Object.keys(edges()), [], ids);
	const tieIds = createMemo(() => Object.keys(ties()), [], ids);
	const clusterIds = createMemo(() => Object.keys(clusters()), [], ids);
	// One memo per id, made once in a root of its own so no reader's cleanup disposes it.
	const per = (collection) => {
		const cache = new Map();
		const disposers = [];
		onCleanup(() => disposers.forEach((dispose) => dispose()));
		return (id) => {
			let memo = cache.get(id);
			if (!memo) cache.set(id, (memo = createRoot((dispose) => {
				disposers.push(dispose);
				return createMemo(() => collection()[id]);
			})));
			return memo();
		};
	};
	return { nodes, edges, ties, clusters, nodeIds, edgeIds, tieIds, clusterIds, node: per(nodes), edge: per(edges), tie: per(ties), cluster: per(clusters) };
}
