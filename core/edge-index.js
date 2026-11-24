// One ordered index of the Document's Edges, in edge order (/core/edge-order.js). Entries are [id, edge], as in Object.entries.
import { edgeEligible } from "./edge-rule.js";
import { orderedEdges } from "./edge-order.js";
const EMPTY = Object.freeze([]);

export function edgeIndex(edges = {}, nodeIds = [], results = {}) {
	const nodes = new Set(nodeIds);
	const incoming = new Map(), outgoing = new Map(), inputs = new Map(), outputs = new Map(), reasons = new Map();
	for (const result of Object.values(results)) for (const broken of result?.broken ?? []) reasons.set(broken.edge, broken);
	const add = (map, key, entry) => { if (!map.has(key)) map.set(key, []); map.get(key).push(entry); };
	const key = (node, port) => JSON.stringify([node, port]);
	const honoured = new Map(), broken = new Map();
	for (const [id, edge] of orderedEdges(edges)) {
		const entry = [id, edge];
		add(incoming, edge.to.node, entry);
		add(outgoing, edge.from.node, entry);
		const input = key(edge.to.node, edge.to.input);
		add(inputs, input, entry);
		add(outputs, key(edge.from.node, edge.from.output), entry);
		const reason = reasons.get(id);
		if (reason) broken.set(input, { broken: reason, brokenEdge: entry });
		else if (edgeEligible(edge, nodes, reason)) honoured.set(input, entry);
	}
	return {
		incoming: (node) => incoming.get(node) ?? EMPTY,
		outgoing: (node) => outgoing.get(node) ?? EMPTY,
		input: (node, input) => inputs.get(key(node, input)) ?? EMPTY,
		output: (node, output) => outputs.get(key(node, output)) ?? EMPTY,
		reason: (id) => reasons.get(id)?.reason,
		feeding: (node, input) => ({ honoured: honoured.get(key(node, input)) ?? null, ...(broken.get(key(node, input)) ?? { broken: undefined, brokenEdge: null }) }),
		// Focus ignores Variables and missing endpoints, but includes muted Edges.
		neighbours: (node, direction) => (direction === 'in' ? incoming.get(node) : outgoing.get(node) ?? EMPTY)?.filter(([, edge]) => nodes.has(edge.from.node) && nodes.has(edge.to.node)).map(([, edge]) => direction === 'in' ? edge.from.node : edge.to.node) ?? EMPTY,
	};
}

export function brokenResults(rows) {
 const results = {};
 for (const [id, edge, input, reason] of rows) (results[id] ??= { broken: [] }).broken.push({ edge, input, reason });
 return results;
}
