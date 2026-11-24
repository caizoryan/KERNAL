import { orderedEdges } from "./edge-order.js";

// Tie-connected components are the routing invalidation unit. Tie layout can depend recursively
// on an earlier Tie's slots, so a chain (including cycles) must be solved together, in original
// Edge order. Untied Edges are independent even when they share a node.
export function routeGroups(edges, ties, nodeIds) {
 const nodes = new Set(nodeIds), groups = [], owner = new Map();
 for (const [id, edge] of Object.entries(edges)) {
  if (!nodes.has(edge.from.node) || !nodes.has(edge.to.node)) continue;
  const list = (edge.ties ?? []).filter((tie) => tie in ties);
  const found = [...new Set(list.map((tie) => owner.get(tie)).filter(Boolean))];
  const group = found[0] ?? { edges: [], ties: new Set() };
  if (!found.length) groups.push(group);
  group.edges.push(id);
  for (const other of found.slice(1)) {
   group.edges.push(...other.edges);
   for (const tie of other.ties) group.ties.add(tie);
   groups.splice(groups.indexOf(other), 1);
  }
  for (const tie of list) group.ties.add(tie);
  for (const tie of group.ties) owner.set(tie, group);
 }
 const order = new Map(orderedEdges(edges).map(([id], i) => [id, i]));
 return groups.map((group) => ({ edges: group.edges.sort((a, b) => order.get(a) - order.get(b)), ties: [...group.ties].sort() }));
}
