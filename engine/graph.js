// Graph compilation: the Document's topology turned into a CompiledGraph (adjacency lists, topological
// order, cycles), rebuilt only when topology or components change, never on data edits or Clock ticks.
// DOM-free.

import { orderedEdges } from "./edge-order.js";
import { expressionReferences, isExpressionSource, parseCached, isBareReference } from "./expression.js";

const EMPTY = Object.freeze([]);
const NO_COMPONENTS = Object.freeze({});

// compileGraph(document, components) -> CompiledGraph:
//   incoming:   Map<node, entry[]> in edge `order`; entry = { id, edge, tree?, error?, bare, sources }
//   outgoing:   Map<node, entry[]> by source node
//   topoOrder:  evaluable node ids, sources first
//   cyclic:     Set of node ids on a dependency cycle (reported, never evaluated)
//   timedNodes: node ids whose component declares `time`
//   brokenByNode: { [node]: [{ edge, input, reason, message }] } for what is knowable from topology
//   subgraphs:  Map<entry id, CompiledGraph> for reusable Function bodies
export function compileGraph(document, components = NO_COMPONENTS, subgraph = false) {
	const nodes = document.nodes ?? {};
	const ids = Object.keys(nodes);
	const incoming = new Map();
	const outgoing = new Map();
	const brokenByNode = {};
	const deps = new Map(ids.map((id) => [id, new Set()]));
	const push = (map, key, entry) => (map.has(key) ? map.get(key).push(entry) : map.set(key, [entry]));
	const broken = (entry, reason, message) => (brokenByNode[entry.edge.to.node] ??= []).push({ edge: entry.id, input: entry.edge.to.input, reason, message });

	for (const [id, edge] of orderedEdges(document.edges)) {
		if (edge.muted || !Object.hasOwn(nodes, edge.to?.node)) continue;
		const entry = { id, edge, sources: [], bare: false };
		if (isExpressionSource(edge.from)) {
			const parsed = parseCached(String(edge.from.expression));
			if (parsed.error) broken(entry, "syntax", parsed.error.message);
			else {
				entry.tree = parsed.tree;
				entry.bare = isBareReference(parsed.tree);
				entry.sources = [...new Set(expressionReferences(edge.from.expression).map((ref) => ref.node))];
			}
		} else if (!Object.hasOwn(nodes, edge.from?.node)) broken(entry, "missing", `no node "${edge.from?.node}"`);
		else entry.sources = [edge.from.node];
		push(incoming, edge.to.node, entry);
		for (const source of entry.sources) {
			if (!Object.hasOwn(nodes, source)) continue; // a missing source reconnects when it appears (recompile)
			push(outgoing, source, entry);
			deps.get(edge.to.node).add(source);
		}
	}

	const { cyclic, topoOrder } = order(ids, deps);
	const timedNodes = ids.filter((id) => components[nodes[id].component]?.time);
	const compiled = { incoming, outgoing, topoOrder, cyclic, timedNodes, brokenByNode, subgraphs: new Map(), components };
	if (!subgraph) for (const entry of ids.filter((id) => components[nodes[id].component]?.relation === "function-entry")) {
		const body = new Set([entry]);
		const queue = [entry];
		let returned;
		while (queue.length) for (const edge of outgoing.get(queue.shift()) ?? []) {
			const next = edge.edge.to.node;
			if (body.has(next)) continue;
			body.add(next);
			if (components[nodes[next].component]?.relation === "function-return") returned ??= next;
			else queue.push(next);
		}
		// Include upstream dependencies, including sources outside the body.
		const all = new Set(body);
		const pending = [...body];
		while (pending.length) for (const edge of incoming.get(pending.shift()) ?? []) for (const source of edge.sources) {
			if (!all.has(source) && nodes[source]) { all.add(source); pending.push(source); }
		}
		const subset = { nodes: Object.fromEntries([...all].map((id) => [id, nodes[id]])), edges: Object.fromEntries(Object.entries(document.edges ?? {}).filter(([, edge]) => all.has(edge.to?.node))) };
		const graph = compileGraph(subset, components, true);
		graph.entry = entry;
		graph.return = returned;
		graph.body = body;
		graph.returns = new Map();
		for (const target of ids.filter((id) => components[nodes[id].component]?.relation === "function-return" && id !== returned)) {
			const members = new Set([entry, target]);
			const todo = [target];
			while (todo.length) for (const edge of incoming.get(todo.shift()) ?? []) for (const source of edge.sources) {
				if (!members.has(source) && nodes[source]) { members.add(source); todo.push(source); }
			}
			const subset = { nodes: Object.fromEntries([...members].map((id) => [id, nodes[id]])), edges: Object.fromEntries(Object.entries(document.edges ?? {}).filter(([, edge]) => members.has(edge.to?.node))) };
			const alternative = compileGraph(subset, components, true);
			alternative.entry = entry;
			alternative.return = target;
			graph.returns.set(target, alternative);
		}
		compiled.subgraphs.set(entry, graph);
	}
	return compiled;
}

export const incomingOf = (compiled, node) => compiled.incoming.get(node) ?? EMPTY;
export const outgoingOf = (compiled, node) => compiled.outgoing.get(node) ?? EMPTY;

// Kahn's algorithm. Nodes left over are on a cycle or downstream of one; the ones that can reach
// themselves are `cyclic`. Those are dropped as dependencies, so everything downstream still evaluates.
function order(ids, deps) {
	const sort = (skip) => {
		const left = new Map();
		const dependents = new Map();
		for (const id of ids) {
			if (skip.has(id)) continue;
			const sources = [...deps.get(id)].filter((source) => !skip.has(source));
			left.set(id, sources.length);
			for (const source of sources) dependents.set(source, [...(dependents.get(source) ?? []), id]);
		}
		const result = [];
		const queue = [...left].filter(([, n]) => n === 0).map(([id]) => id);
		while (queue.length) {
			const id = queue.shift();
			result.push(id);
			for (const next of dependents.get(id) ?? []) if (left.set(next, left.get(next) - 1).get(next) === 0) queue.push(next);
		}
		return result;
	};
	const first = sort(new Set());
	if (first.length === ids.length) return { cyclic: new Set(), topoOrder: first };
	const placed = new Set(first);
	const stuck = new Set(ids.filter((id) => !placed.has(id)));
	const cyclic = new Set([...stuck].filter((id) => reaches(id, id, deps, stuck)));
	return { cyclic, topoOrder: sort(cyclic) };
}

// Whether `from` depends (through nodes in `within`) on `target`.
function reaches(from, target, deps, within) {
	const seen = new Set();
	const stack = [...deps.get(from)];
	while (stack.length) {
		const id = stack.pop();
		if (id === target) return true;
		if (seen.has(id) || !within.has(id)) continue;
		seen.add(id);
		stack.push(...deps.get(id));
	}
	return false;
}

const sameEdge = (a, b) =>
	a === b ||
	(a.from?.node === b.from?.node && a.from?.output === b.from?.output && a.from?.expression === b.from?.expression &&
		a.to?.node === b.to?.node && a.to?.input === b.to?.input && a.order === b.order && a.handles === b.handles && !!a.muted === !!b.muted);

// Whether a compiled graph for `prev` is out of date for `next`: nodes added, removed or given another
// component, edges added/removed/rewired/reordered/muted, or the component set replaced. Data edits,
// moves and Clock ticks all answer false. Cheap: structural sharing makes most checks `===`.
export function topologyChanged(prev, next, prevComponents, nextComponents) {
	if (prevComponents !== nextComponents) return true;
	if (!prev || !next) return prev !== next;
	if (prev.nodes !== next.nodes) {
		const [a, b] = [Object.keys(prev.nodes ?? {}), Object.keys(next.nodes ?? {})];
		if (a.length !== b.length) return true;
		for (const id of b) {
			const before = prev.nodes[id];
			const after = next.nodes[id];
			if (!before) return true;
			if (before !== after && (before.component !== after.component)) return true;
		}
	}
	if (prev.edges !== next.edges) {
		const [a, b] = [Object.keys(prev.edges ?? {}), Object.keys(next.edges ?? {})];
		if (a.length !== b.length) return true;
		for (const id of b) if (!prev.edges[id] || !sameEdge(prev.edges[id], next.edges[id])) return true;
	}
	return false;
}

// A compiled graph for `next`, reusing `compiled` when the topology did not change.
export function recompile(compiled, prevDocument, nextDocument, components = NO_COMPONENTS) {
	return compiled && !topologyChanged(prevDocument, nextDocument, compiled.components, components) ? compiled : compileGraph(nextDocument, components);
}
