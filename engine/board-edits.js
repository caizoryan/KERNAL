// The Board's node edits ported from v1 (core/edits.js): splice a new node onto wires, swap two nodes, merge one into
// another, connect matching ports, pass through, resize. Each returns one Transaction ({ name, operations }) or null
// when nothing fits. DOM-free; `components` maps names to modules or manifests ({ inputs, outputs, schema }).

import { set, insert, remove } from "./operations.js";
import { withEdgeOrder } from "./edge-order.js";
import { isExpressionSource } from "./expression.js";
import { componentInput } from "./handles.js";
import { idAllocator, movedSource, removeNodes } from "./edits.js";

const portsOf = (components, document, node, side) => {
	const spec = components[document.nodes[node]?.component];
	if (side === "outputs") return spec?.outputs ?? {};
	return Object.fromEntries(Object.keys(spec?.inputs ?? spec?.schema ?? {}).map((name) => [name, componentInput(spec, name)]).filter(([, port]) => port));
};
const wire = (edge) => edge && !isExpressionSource(edge.from) && edge.from?.node !== undefined;

// Adds a node of `component` in the middle of the selected wires: A → B becomes A → new → B where the new node has an input
// taking what the wire carries and an output of that kind B's input takes. Other wires stay. With `each` false one node
// takes every wire it can (a second wire into an input that doesn't collect is skipped, and wires reaching the same input
// share one wire out); with `each` every wire gets its own node. `name(n)` names the n-th new node. { transaction, ids } or null.
export function addNodeOnEdges(document, components, edgeIds, { component, name, each = false, alloc = idAllocator(document.edges) }) {
	const spec = components[component];
	if (!spec) return null;
	const inputs = Object.fromEntries(Object.keys(spec.inputs ?? spec.schema ?? {}).map((port) => [port, componentInput(spec, port)]).filter(([, port]) => port));
	const outputs = spec.outputs ?? {};
	const kindOf = (node, side, port) => portsOf(components, document, node, side)[port]?.kind;
	const pick = (ports, kind, ...preferred) => {
		const matching = Object.keys(ports).filter((port) => ports[port]?.kind === kind);
		return preferred.find((port) => matching.includes(port)) ?? matching[0];
	};
	const operations = [];
	const ids = [];
	let shared = null;
	const usedIn = new Set();
	const sharedOut = new Set();
	for (const edgeId of edgeIds) {
		const edge = document.edges[edgeId];
		if (!wire(edge) || edge.to.input === undefined) continue;
		const kind = kindOf(edge.from.node, "outputs", edge.from.output);
		if (!kind || kindOf(edge.to.node, "inputs", edge.to.input) !== kind) continue;
		const input = pick(inputs, kind, edge.to.input, edge.from.output);
		const output = pick(outputs, kind, edge.from.output, edge.to.input);
		if (!input || !output) continue;
		if (!each && shared && usedIn.has(input) && !inputs[input].collect) continue;
		if (each || !shared) {
			const [a, b] = [document.nodes[edge.from.node], document.nodes[edge.to.node]];
			const id = name(ids.length);
			operations.push(insert(["nodes", id], { component, x: Math.round(((a.x ?? 0) + (b.x ?? 0)) / 2), y: Math.round(((a.y ?? 0) + (b.y ?? 0)) / 2), data: {} }));
			ids.push(id);
			if (!each) shared = id;
			usedIn.clear();
			sharedOut.clear();
		}
		const node = each ? ids.at(-1) : shared;
		usedIn.add(input);
		operations.push(remove(["edges", edgeId]), insert(["edges", alloc("edge-")], { from: edge.from, to: { node, input } }));
		const key = `${edge.to.node}\0${edge.to.input}\0${output}`;
		if (each || !sharedOut.has(key)) {
			sharedOut.add(key);
			operations.push(insert(["edges", alloc("edge-")], { from: { node, output }, to: edge.to, ...(edge.order !== undefined && { order: edge.order }) }));
		}
	}
	if (!ids.length) return null;
	return { transaction: { name: `add ${component.split("/").at(-1)} on wires`, operations: withEdgeOrder(document, operations) }, ids };
}

// Swaps two nodes: they trade places, and every wire into or out of one that fits the other moves to the same port on it
// (a wire between them turns around). A wire fits when the other node has a port of that name and, where both are
// declared, of the same kind. A wire that doesn't fit stays. Null when none fits, so nothing moves.
export function swapNodes(document, components, [a, b]) {
	if (!a || !b || a === b || !document.nodes[a] || !document.nodes[b]) return null;
	const other = { [a]: b, [b]: a };
	const fits = (node, side, port) => {
		const theirs = portsOf(components, document, other[node], side);
		if (!(port in theirs)) return false;
		const [kind, before] = [theirs[port]?.kind, portsOf(components, document, node, side)[port]?.kind];
		return kind === undefined || before === undefined || kind === before;
	};
	const operations = [];
	for (const [id, edge] of Object.entries(document.edges)) {
		if (!wire(edge)) continue;
		const [from, to] = [other[edge.from.node], other[edge.to.node]];
		if (!from && !to) continue;
		if ((from && !fits(edge.from.node, "outputs", edge.from.output)) || (to && !fits(edge.to.node, "inputs", edge.to.input))) continue;
		operations.push(set(["edges", id], { ...structuredClone(edge), from: movedSource(edge.from, other), to: { ...edge.to, node: to ?? edge.to.node } }));
	}
	if (!operations.length) return null;
	const [first, second] = [document.nodes[a], document.nodes[b]];
	for (const key of ["x", "y"]) if (first[key] !== undefined && second[key] !== undefined && first[key] !== second[key]) operations.push(set(["nodes", a, key], second[key]), set(["nodes", b, key], first[key]));
	return { name: "swap nodes", operations };
}

// Merges node `a` into `b`, both of one component: every wire into or out of `a` moves to the same port on `b`, then `a`
// is deleted and its members join `b`. A wire between the two, or one `b` has already, is dropped. Null when the two
// differ in component, or a wire into `a` would land on an input of `b` that is taken and doesn't collect.
export function mergeInto(document, components, [a, b]) {
	if (!a || !b || a === b || !document.nodes[a] || !document.nodes[b]) return null;
	if (document.nodes[a].component !== document.nodes[b].component) return null;
	const inputs = portsOf(components, document, b, "inputs");
	const same = (x, y) => x.from.node === y.from.node && x.from.output === y.from.output && x.to.node === y.to.node && x.to.input === y.to.input;
	const touches = (edge, node) => edge.to.node === node || (wire(edge) && edge.from.node === node);
	const kept = Object.values(document.edges).filter((edge) => !touches(edge, a));
	const operations = [];
	for (const [id, edge] of Object.entries(document.edges)) {
		if (!touches(edge, a)) continue;
		const between = touches(edge, b);
		const moved = { ...structuredClone(edge), from: movedSource(edge.from, { [a]: b }), to: { ...edge.to, node: edge.to.node === a ? b : edge.to.node } };
		if (between || kept.some((other) => wire(other) && wire(moved) && same(other, moved))) {
			operations.push(remove(["edges", id]));
			continue;
		}
		if (edge.to.node === a && !inputs[edge.to.input]?.collect && kept.some((other) => other.to.node === b && other.to.input === edge.to.input)) return null;
		kept.push(moved);
		operations.push(set(["edges", id], moved));
	}
	for (const [id, node] of Object.entries(document.nodes)) if (node.container === a) operations.push(id === b ? remove(["nodes", id, "container"]) : set(["nodes", id, "container"], b));
	operations.push(remove(["nodes", a]));
	return { name: "merge nodes", operations };
}

// Wires every output of `a` into the input of `b` with the same name, where the kinds, if declared, agree. An input that is
// taken and doesn't collect is left as it is. Null when nothing matches.
export function connectMatching(document, components, [a, b], { alloc = idAllocator(document.edges) } = {}) {
	if (!a || !b || a === b || !document.nodes[a] || !document.nodes[b]) return null;
	const [outs, ins] = [portsOf(components, document, a, "outputs"), portsOf(components, document, b, "inputs")];
	const taken = (input) => !ins[input]?.collect && Object.values(document.edges).some((edge) => edge.to.node === b && edge.to.input === input);
	const already = (name) => Object.values(document.edges).some((edge) => wire(edge) && edge.from.node === a && edge.from.output === name && edge.to.node === b && edge.to.input === name);
	const names = Object.keys(outs).filter((name) => name in ins && !taken(name) && !already(name) && (outs[name]?.kind === undefined || ins[name]?.kind === undefined || outs[name].kind === ins[name].kind));
	if (!names.length) return null;
	const operations = names.map((name) => insert(["edges", alloc("edge-")], { from: { node: a, output: name }, to: { node: b, input: name } }));
	return { name: "connect matching ports", operations: withEdgeOrder(document, operations) };
}

// Lets nodes pass through (skip their transform and hand on what they receive), or stops that when all of them do already.
export function passThroughNodes(document, ids) {
	const nodes = ids.filter((id) => document.nodes[id]);
	const off = nodes.length > 0 && nodes.every((id) => document.nodes[id].passThrough);
	const operations = nodes.filter((id) => !document.nodes[id].passThrough !== off).map((id) => (off ? remove(["nodes", id, "passThrough"]) : insert(["nodes", id, "passThrough"], true)));
	return { name: off ? "stop passing through" : "pass through", operations };
}

// Replaces `ids` with new nodes of `component`, keeping data fields of matching name+kind, compatible incoming/outgoing
// wires, Expressions pointing to renamed nodes, and Container membership. Returns { transaction, ids } or null.
export function replaceNodes(document, components, ids, { component, name, alloc = idAllocator({ ...document.nodes, ...document.edges }) }) {
	const spec = components[component];
	if (!spec) return null;
	const short = component.split("/").at(-1);
	const renamed = {};
	const inserts = [];
	const usedNodes = new Set(Object.keys(document.nodes));
	const pickId = () => {
		if (name) return name();
		let n = 1;
		while (usedNodes.has(`${short}${n}`)) n++;
		const id = `${short}${n}`;
		usedNodes.add(id);
		return id;
	};
	for (const old of ids) {
		const node = document.nodes[old];
		if (!node) continue;
		const oldSchema = components[node.component]?.schema ?? {};
		const data = Object.fromEntries(
			Object.entries(node.data ?? {}).filter(([field]) => oldSchema[field] && spec.schema?.[field] && oldSchema[field].kind === spec.schema[field].kind),
		);
		const nextId = pickId();
		renamed[old] = nextId;
		inserts.push(insert(["nodes", nextId], { ...structuredClone(node), component, data: structuredClone(data) }));
	}
	const oldIds = Object.keys(renamed);
	if (!oldIds.length) return null;
	for (const op of inserts) {
		const c = op.value.container;
		if (renamed[c]) op.value.container = renamed[c];
	}
	const repointed = Object.entries(document.nodes)
		.filter(([id, node]) => !renamed[id] && renamed[node.container])
		.map(([id, node]) => set(["nodes", id, "container"], renamed[node.container]));
	const keeps = (nodeId, side, port) => {
		if (port === undefined) return true;
		const before = portsOf(components, document, nodeId, side)[port]?.kind;
		const after = side === "outputs" ? spec.outputs?.[port]?.kind : componentInput(spec, port)?.kind;
		return before !== undefined && before === after;
	};
	const edgeInserts = [];
	for (const edge of Object.values(document.edges)) {
		if (isExpressionSource(edge.from)) {
			const toNew = renamed[edge.to.node];
			const nextFrom = movedSource(edge.from, renamed);
			if (!toNew && nextFrom.expression === edge.from.expression) continue;
			if (toNew && !keeps(edge.to.node, "inputs", edge.to.input)) continue;
			if (toNew) edgeInserts.push(insert(["edges", alloc("edge-")], { ...structuredClone(edge), from: nextFrom, to: { ...edge.to, node: toNew } }));
			continue;
		}
		const [fromNew, toNew] = [renamed[edge.from?.node], renamed[edge.to.node]];
		if (!fromNew && !toNew) continue;
		if (fromNew && !keeps(edge.from.node, "outputs", edge.from.output)) continue;
		if (toNew && !keeps(edge.to.node, "inputs", edge.to.input)) continue;
		edgeInserts.push(insert(["edges", alloc("edge-")], { ...structuredClone(edge), from: movedSource(edge.from, renamed), to: { ...edge.to, node: toNew ?? edge.to.node } }));
	}
	const removal = removeNodes(document, oldIds).operations.filter((op) => !(op.path[0] === "nodes" && op.path[2] === "container"));
	return { transaction: { name: `replace with ${short}`, operations: withEdgeOrder(document, [...removal, ...inserts, ...edgeInserts, ...repointed]) }, ids: oldIds.map((id) => renamed[id]) };
}

// A node's Board box set by hand (`bounds`: any of x, y, width, height): layout only, apart from the component's own data.
export function resizeNode(document, id, bounds) {
	const node = document.nodes[id];
	if (!node) throw new Error(`no node "${id}"`);
	const operations = Object.entries(bounds)
		.filter(([field, value]) => ["x", "y", "width", "height"].includes(field) && value !== node[field])
		.map(([field, value]) => {
			if (!Number.isFinite(value) || (["width", "height"].includes(field) && value <= 0)) throw new Error(`invalid node ${field}`);
			return (field in node ? set : insert)(["nodes", id, field], value);
		});
	return { name: "resize node", operations };
}

