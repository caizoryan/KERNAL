// Shared connection eligibility. Edge order is preserved by callers; the last eligible Edge
// honours a scalar input, while collecting inputs receive all eligible Edges in that order.
export function edgeEligible(edge, nodes, reason) {
 const has = (id) => nodes instanceof Set ? nodes.has(id) : id in nodes;
 return !edge.muted && has(edge.to.node) && (edge.from.variable !== undefined || edge.from.expression !== undefined || has(edge.from.node)) && !reason;
}
