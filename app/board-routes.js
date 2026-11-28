// Only per-node geometry observes Results; equality on port coordinates stops value-only changes.
// Routing observes a Tie-connected component, never the aggregate Document or Results signals.
import { createMemo, createRoot, onCleanup } from "solid-js";
import { sameList } from "/core/stable-list.js";
import { portsOf, portGeometry, portPoint, samePorts } from "/core/board-layout.js";
import { routeGroups } from "/core/route-groups.js";
import { tieLayout } from "/core/ties.js";

const STUB_LENGTH = 18; // a Stub ends this far right of its output port
const NO_STUBS = () => new Set();

export function boardRoutes({ stubs = NO_STUBS, collapsedAt = () => null, read, results, components, size, pin, grid, geometry, noPortNames, pitch, onRoute = () => {} }) {
 const disposers = [];
 onCleanup(() => disposers.forEach((dispose) => dispose()));
 const cached = (make) => {
  const memos = new Map();
  return (id) => {
   if (!memos.has(id)) memos.set(id, createRoot((dispose) => { disposers.push(dispose); return make(id); }));
   return memos.get(id)();
  };
 };
 const names = cached((id) => createMemo(() => {
  const node = read.node(id);
  const nodes = components[node?.component]?.relation === "function-call" ? read.nodes() : { [id]: node };
  return portsOf({ nodes }, components, id, results()[id]);
 }, undefined, { equals: (a, b) => !!a && sameList(a.inputs, b.inputs) && sameList(a.outputs, b.outputs) }));
 const ports = cached((id) => createMemo(() => {
  const pinned = pin(id);
  return portGeometry({ node: read.node(id), names: names(id), pin: pinned, grid: pinned ? null : grid()?.[id], view: pinned ? geometry() : null, size: size(id), noPortNames: noPortNames() });
 }, undefined, { equals: samePorts }));
 // Topology changes replace component roots; position changes read individual ties, not topology.
 const groups = createMemo(() => routeGroups(read.edges(), Object.fromEntries(read.tieIds().map((id) => [id, true])), read.nodeIds()));
 const routed = createMemo(() => {
  const edgeMemos = new Map(), tieMemos = new Map();
  for (const group of groups()) {
   const layout = createMemo(() => {
    const edges = Object.fromEntries(group.edges.map((id) => [id, read.edge(id)]));
    const ends = Object.fromEntries(group.edges.map((id) => {
     const edge = edges[id];
     // An end hidden in a collapsed Container attaches to that box's header: outputs leave its right edge, inputs enter its left.
     const fromBox = collapsedAt(edge.from.node), toBox = collapsedAt(edge.to.node);
     const from = fromBox ? { x: fromBox.x + fromBox.width, y: fromBox.y + fromBox.height / 2 } : portPoint(ports(edge.from.node), "output", edge.from.output);
     // A Stub is not routed to its Container's port: it is a short line off the member's output (ADR 0032, decision 6).
     const to = toBox ? { x: toBox.x, y: toBox.y + toBox.height / 2 } : stubs().has(id) ? { x: from.x + STUB_LENGTH, y: from.y } : portPoint(ports(edge.to.node), "input", edge.to.input);
     return [id, { from, to }];
    }));
    group.edges.forEach(onRoute);
    return tieLayout({ edges, ends, ties: Object.fromEntries(group.ties.map((id) => [id, read.tie(id)])) }, pitch());
   });
   for (const id of group.edges) edgeMemos.set(id, () => layout().routes[id]);
   for (const id of group.ties) tieMemos.set(id, () => layout().ties[id]);
  }
  return { edgeMemos, tieMemos };
 });
 const route = cached((id) => createMemo(() => routed().edgeMemos.get(id)?.() ?? []));
 const tie = cached((id) => createMemo(() => routed().tieMemos.get(id)?.()));
 const tieIds = createMemo(() => [...routed().tieMemos.keys()], [], { equals: sameList });
 const all = () => ({ routes: Object.fromEntries(read.edgeIds().map((id) => [id, route(id)])), ties: Object.fromEntries(tieIds().map((id) => [id, tie(id)])) });
 return { port: (id, side, name) => portPoint(ports(id), side, name), route, tie, tieIds, all };
}
