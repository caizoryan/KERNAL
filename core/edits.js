// Edits: the Board's gestures turned into transactions ({ name, operations }) against a Document.
// Each multi-node edit is one transaction, so it applies, and undoes, all at once. DOM-free.

import { applyTransaction } from "./operations.js";
import { isVariableSource } from "./evaluate.js";
import { componentName } from "./component-versions.js";
import { withEdgeOrder, orderEdges, orderedEdges } from "./edge-order.js";
import { carriesMarks, handlesMuted } from "./handle-edits.js";
import { expressionError, isExpressionSource, rewriteReferences } from "./expression.js";

export function addNode(document, { id, component, x, y }) {
	return { name: `add ${component}`, operations: [insert(["nodes", id], { component, x, y, data: {} })] };
}

// The components that can feed a Frame: those declaring an output of kind "marks", sorted by name.
export function markComponents(components) {
	return Object.keys(components)
		.filter((name) => Object.values(components[name]?.outputs ?? {}).some((port) => port?.kind === "marks"))
		.sort();
}

// The name of a port of `kind` among `ports`, preferring one called `preferred`; undefined if none.
const portOfKind = (ports, kind, preferred) => {
	const matching = Object.entries(typeof ports === "object" ? ports ?? {} : {}).filter(([, port]) => port?.kind === kind).map(([name]) => name);
	return matching.includes(preferred) ? preferred : matching[0];
};

// Adds a node at (x, y) and wires its marks output into `frame`'s marks input; its Handle travels
// with them (ADR 0028). Null when the component has no marks output (or the Frame no marks input).
export function addNodeIntoFrame(document, components, frame, { component, id, x, y, newId }) {
	const outputs = components[component]?.outputs;
	const inputs = components[document.nodes[frame]?.component]?.inputs;
	const marksOut = portOfKind(outputs, "marks", "marks");
	const marksIn = portOfKind(inputs, "marks", "marks");
	if (!marksOut || !marksIn) return null;
	const edge = insert(["edges", unused(document.edges, newId)], { from: { node: id, output: marksOut }, to: { node: frame, input: marksIn } });
	const operations = [...addNode(document, { id, component, x, y }).operations, edge];
	return { name: `add ${component} into ${frame}`, operations: withEdgeOrder(document, operations) };
}

// Adds a node in the middle of the selected connections. A connection is spliced when the new node
// has an input that takes what it carries and an output of that kind the target input takes: A → B
// becomes A → new → B. Any other connection is left as it is. With `each` false one node takes all
// the connections it can (a second connection into an input that doesn't collect stays as it was,
// and connections that would reach the same target input share one connection out); with `each`
// true every connection gets a node of its own. Returns null when no connection can be spliced.
export function addNodeOnEdges(document, components, edgeIds, { component, newId, each = false }) {
	const spec = components[component];
	if (!spec || typeof spec.inputs !== "object" || typeof spec.outputs !== "object") return null;
	const kindOf = (node, side, port) => components[document.nodes[node]?.component]?.[side]?.[port]?.kind;
	const pick = (ports, kind, ...preferred) => {
		const matching = Object.entries(ports).filter(([, port]) => port.kind === kind).map(([name]) => name);
		return preferred.find((name) => matching.includes(name)) ?? matching[0];
	};
	const operations = [];
	const ids = [];
	let group = null; // the node shared by all connections, when not `each`
	const sharedOut = new Set();
	const usedIn = new Set();
	const edgeIdsTaken = { ...document.edges };
	const newEdgeId = () => {
		const id = unused(edgeIdsTaken, newId);
		edgeIdsTaken[id] = true;
		return id;
	};
	for (const edgeId of edgeIds) {
		const edge = document.edges[edgeId];
		if (!edge?.from.output || !edge.to.input) continue;
		const kind = kindOf(edge.from.node, "outputs", edge.from.output);
		if (!kind || kindOf(edge.to.node, "inputs", edge.to.input) !== kind) continue;
		const input = pick(spec.inputs, kind, edge.to.input, edge.from.output);
		const output = pick(spec.outputs, kind, edge.from.output, edge.to.input);
		if (!input || !output) continue;
		if (!each && group && usedIn.has(input) && !spec.inputs[input].collect) continue;
		if (each || !group) {
			const a = document.nodes[edge.from.node];
			const b = document.nodes[edge.to.node];
			const id = `${componentName(component)}-${unused(document.nodes, newId)}`;
			operations.push(insert(["nodes", id], { component, x: Math.round((a.x + b.x) / 2), y: Math.round((a.y + b.y) / 2), data: {} }));
			ids.push(id);
			if (!each) group = id;
			usedIn.clear();
			sharedOut.clear();
		}
		const node = each ? ids.at(-1) : group;
		usedIn.add(input);
		operations.push(remove(["edges", edgeId]));
		operations.push(insert(["edges", newEdgeId()], { from: edge.from, to: { node, input } }));
		const outKey = `${edge.to.node}\0${edge.to.input}\0${output}`;
		if (each || !sharedOut.has(outKey)) {
			sharedOut.add(outKey);
			operations.push(insert(["edges", newEdgeId()], { from: { node, output }, to: edge.to, ...(edge.order !== undefined && { order: edge.order }) }));
		}
	}
	if (!ids.length) return null;
	return { transaction: { name: `add ${component} on connections`, operations: withEdgeOrder(document, [...operations, ...emptiedTies(document, operations)]) }, ids };
}

// Replaces nodes with a new component, each in place: same position and size, same cluster, and the
// data fields the new schema shares by name and kind. A connection is kept where the node at its end
// has a port of the same name and kind in the new component (an input or output the new one lacks, or
// of another kind, drops its connection). Connections naming no port are kept. Returns null for a
// component that cannot be replaced into (unknown, or one whose ports are open-ended).
export function replaceNodes(document, components, ids, { component, newId }) {
	const spec = components[component];
	if (!spec) return null;
	const renamed = {};
	const operations = [];
	for (const old of ids) {
		const node = document.nodes[old];
		if (!node) continue;
		const oldSchema = components[node.component]?.schema ?? {};
		const data = Object.fromEntries(
			Object.entries(node.data ?? {}).filter(([field]) => oldSchema[field] && spec.schema?.[field] && oldSchema[field].kind === spec.schema[field].kind)
		);
		renamed[old] = `${componentName(component)}-${unused(document.nodes, newId)}`;
		operations.push(insert(["nodes", renamed[old]], { ...structuredClone(node), component, data: structuredClone(data) }));
	}
	if (!Object.keys(renamed).length) return null;
	const taken = { ...document.edges };
	const keeps = (node, side, port) => {
		if (port === undefined) return true;
		const before = components[document.nodes[node]?.component]?.[side]?.[port]?.kind;
		const after = spec[side]?.[port]?.kind;
		return before !== undefined && before === after;
	};
	const edgeOperations = [];
	for (const edge of Object.values(document.edges)) {
		const [fromNew, toNew] = [renamed[edge.from.node], renamed[edge.to.node]];
		if (!fromNew && !toNew) continue;
		if (fromNew && !keeps(edge.from.node, "outputs", edge.from.output)) continue;
		if (toNew && !keeps(edge.to.node, "inputs", edge.to.input)) continue;
		const id = unused(taken, newId);
		taken[id] = true;
		edgeOperations.push(insert(["edges", id], { ...structuredClone(edge), from: movedSource(edge.from, renamed), to: { ...edge.to, node: toNew ?? edge.to.node } }));
	}
	// Remove the old nodes with their connections, then put the new ones into the old ones' clusters.
	const removal = nodeRemovals(document, Object.keys(renamed)).filter((op) => op.path[0] !== "clusters");
	const clusters = Object.entries(document.clusters ?? {})
		.filter(([, cluster]) => cluster.nodes.some((node) => renamed[node]))
		.map(([id, cluster]) => set(["clusters", id, "nodes"], cluster.nodes.map((node) => renamed[node] ?? node)));
	const rebuilt = [...removal, ...operations, ...edgeOperations, ...clusters];
	return { transaction: { name: `replace with ${component}`, operations: withEdgeOrder(document, [...rebuilt, ...emptiedTies(document, rebuilt)]) }, ids: Object.values(renamed) };
}

// Swaps two nodes: they trade places (x and y), and every connection into or out of one that fits
// the other moves to the same port on it; a connection between them turns around when both its
// ends fit. A connection fits when the other node has a port of that name (an open-ended input
// takes any name, and an output may be one only evaluation names, found in `results`) and, where
// both kinds are declared, of the same kind; one naming no port always fits. A connection that
// does not fit stays with the node it is on. Returns null when no connection fits, so nothing
// moves at all, places included.
export function swapConnections(document, components, [a, b], results = {}) {
	if (!a || !b || a === b || !document.nodes[a] || !document.nodes[b]) return null;
	const other = { [a]: b, [b]: a };
	const fits = (node, side, port) => {
		if (port === undefined) return true;
		const declared = (id) => components[document.nodes[id].component]?.[side];
		const ports = declared(other[node]);
		if (side === "inputs" && typeof ports === "string") return true;
		const kind = typeof ports === "object" ? ports[port]?.kind : undefined;
		const exists = (typeof ports === "object" && port in ports) || (side === "outputs" && port in (results[other[node]]?.outputs ?? {}));
		const before = declared(node)?.[port]?.kind;
		return exists && (kind === undefined || before === undefined || kind === before);
	};
	const operations = [];
	for (const [id, edge] of Object.entries(document.edges)) {
		const [from, to] = [other[edge.from.node], other[edge.to.node]];
		if (!from && !to) continue;
		if ((from && !fits(edge.from.node, "outputs", edge.from.output)) || (to && !fits(edge.to.node, "inputs", edge.to.input))) continue;
		operations.push(set(["edges", id], { ...structuredClone(edge), from: movedSource(edge.from, other), to: { ...edge.to, node: to ?? edge.to.node } }));
	}
	if (!operations.length) return null;
	const [first, second] = [document.nodes[a], document.nodes[b]];
	for (const key of ["x", "y"]) {
		if (first[key] === second[key] || first[key] === undefined || second[key] === undefined) continue;
		operations.push(set(["nodes", a, key], second[key]), set(["nodes", b, key], first[key]));
	}
	return { name: "swap nodes", operations };
}

// Merges node `a` into node `b`, both of one component: every connection into or out of `a` moves to
// the same port on `b`, then `a` is deleted. A connection between the two, or one `b` already has, is
// dropped. An output only evaluation names (found in `results`) must exist on `b` too. Returns null
// when the two differ in component, or when a connection would not fit: its output missing on `b`,
// or its input already taken on `b` and not one that collects.
export function mergeNodes(document, components, [a, b], results = {}) {
	if (!a || !b || a === b || !document.nodes[a] || !document.nodes[b]) return null;
	if (document.nodes[a].component !== document.nodes[b].component) return null;
	const spec = components[document.nodes[a].component];
	const same = (x, y) => x.from.node === y.from.node && x.from.output === y.from.output && x.to.node === y.to.node && x.to.input === y.to.input;
	const kept = Object.values(document.edges).filter((edge) => edge.from.node !== a && edge.to.node !== a);
	const operations = [];
	for (const [id, edge] of Object.entries(document.edges)) {
		if (edge.from.node !== a && edge.to.node !== a) continue;
		if (edge.from.node === b || edge.to.node === b) continue; // left for removeNodes to drop
		const moved = { ...structuredClone(edge), from: movedSource(edge.from, { [a]: b }), to: { ...edge.to, node: edge.to.node === a ? b : edge.to.node } };
		if (kept.some((other) => same(other, moved))) continue;
		if (edge.from.node === a && edge.from.output !== undefined) {
			const declared = typeof spec?.outputs === "object" && edge.from.output in spec.outputs;
			if (!declared && !(edge.from.output in (results[b]?.outputs ?? {}))) return null;
		}
		if (edge.to.node === a && edge.to.input !== undefined) {
			const input = typeof spec?.inputs === "object" ? spec.inputs[edge.to.input] : undefined;
			if (!input?.collect && kept.some((other) => other.to.node === b && other.to.input === edge.to.input)) return null;
		}
		kept.push(moved);
		operations.push(set(["edges", id], moved));
	}
	const removal = nodeRemovals(document, [a]).filter((op) => !(op.path[0] === "edges" && operations.some((moved) => moved.path[1] === op.path[1])));
	const merged = [...operations, ...removal];
	return { name: "merge nodes", operations: [...merged, ...emptiedTies(document, merged)] };
}

// Moves nodes by (dx, dy), with the ties that go with them: those whose every edge has both ends among
// the nodes, and the `ties` given (the selected ones), each once.
export function moveNodes(document, ids, dx, dy, { ties = [] } = {}) {
	const operations = ids.flatMap((id) => [
		set(["nodes", id, "x"], document.nodes[id].x + dx),
		set(["nodes", id, "y"], document.nodes[id].y + dy),
	]);
	const carried = tiesMovingWith(document, ids, dx, dy);
	const alone = moveTies(document, ties.filter((tie) => !carried.ties.has(tie)), dx, dy);
	return { name: ids.length ? "move nodes" : alone.name, operations: [...operations, ...carried.operations, ...alone.operations] };
}

// A tie travels with nodes when every edge it serves has both ends among them; a tie that also
// serves a node left behind stays put.
function tiesMovingWith(document, ids, dx, dy) {
	const moving = new Set(ids);
	const served = {};
	for (const edge of Object.values(document.edges)) {
		const inside = moving.has(edge.from.node) && moving.has(edge.to.node);
		for (const tie of edge.ties ?? []) served[tie] = (served[tie] ?? true) && inside;
	}
	const ties = Object.keys(served).filter((tie) => served[tie]);
	return { ties: new Set(ties), operations: moveTies(document, ties, dx, dy).operations };
}

// Bounds are node layout, separate from the component's artwork/data dimensions.
export function resizeNode(document, id, bounds) {
	const node = document.nodes[id];
	const operations = Object.entries(bounds)
		.filter(([field, value]) => ["x", "y", "width", "height"].includes(field) && value !== node[field])
		.map(([field, value]) => {
			if (!Number.isFinite(value) || (["width", "height"].includes(field) && value <= 0)) throw new Error(`invalid node ${field}`);
			return (field in node ? set : insert)(["nodes", id, field], value);
		});
	return { name: "resize node", operations };
}

// Deleting nodes also deletes their drawn edges and every edge into them, and drops them from their
// clusters. References from them stay, broken.
export function removeNodes(document, ids) {
	const operations = nodeRemovals(document, ids, { keepReferences: true });
	return { name: "delete nodes", operations: [...operations, ...emptiedTies(document, operations)] };
}

// The removals of nodes alone: their edges, their place in clusters, the nodes. Ties are left to the
// caller, who adds `emptiedTies` over everything it removes. With `keepReferences`, References from
// the nodes stay, broken (ADR 0011); the ones into them still go. Replacing and merging rebuild
// those edges on other nodes, so they take them all.
function nodeRemovals(document, ids, { keepReferences = false } = {}) {
	const removing = new Set(ids);
	const operations = [];
	for (const [id, edge] of Object.entries(document.edges)) {
		const kept = keepReferences && edge.reference && !removing.has(edge.to.node);
		if (!kept && (removing.has(edge.from.node) || removing.has(edge.to.node))) operations.push(remove(["edges", id]));
	}
	operations.push(...leaveClusters(document, removing));
	for (const id of ids) operations.push(remove(["nodes", id]));
	return operations;
}

// ⌫ on a selection: its nodes (with their edges), its edges, and its ties, as one transaction. A selected
// tie comes off the edges that stay; a tie left with no edge goes too, whether selected or emptied by the rest.
export function removeSelection(document, { nodes = [], edges = [], ties = [] }) {
	const operations = nodeRemovals(document, nodes, { keepReferences: true });
	const gone = new Set(operations.filter((op) => op.path[0] === "edges").map((op) => op.path[1]));
	for (const id of edges) {
		if (!document.edges[id] || gone.has(id)) continue;
		gone.add(id);
		operations.push(remove(["edges", id]));
	}
	const removing = new Set(ties.filter((id) => document.ties?.[id]));
	for (const [id, edge] of Object.entries(document.edges)) {
		if (gone.has(id) || !edge.ties?.some((tie) => removing.has(tie))) continue;
		operations.push(withoutTies(id, edge, removing));
	}
	for (const id of emptiedTies(document, operations)) removing.add(id.path[1]);
	for (const id of removing) operations.push(remove(["ties", id]));
	return { name: nodes.length ? "delete nodes" : edges.length ? "delete edges" : "delete ties", operations };
}

// An edge runs from one node's output to another node's input, and goes last among the edges into
// that input (/core/edge-order.js). Drawing the same edge twice changes nothing.
// With `reference` the edge is a Reference (ADR 0011): evaluated like any edge, but not drawn on the Board.
// An edge always names both ports. Dropped on an "ANY" node (a function or variable), which has
// no fixed slots, it takes the output's name as its input.
export function connect(document, { id, from, to, reference }) {
	if (isExpressionSource(from)) return setExpression(document, { id, to, expression: from.expression });
	// A Reference may come from a Variable, `from: { variable }`, which has no output to name, or a
	// node's field, `from: { node, field }` (a Field Reference).
	const variable = isVariableSource(from) || from.field !== undefined;
	if (variable && from.field !== undefined && from.node === undefined) throw new Error("a Field Reference needs its node (from.node)");
	if (from.output === undefined && !variable) return { name: "connect", operations: [] };
	if (variable && !reference) throw new Error(`a ${from.field !== undefined ? "field" : "Variable"} can only be connected as a Reference (reference: true)`);
	if (variable && to.input === undefined) throw new Error(`a Reference from a ${from.field !== undefined ? "field" : "Variable"} needs the target input (to.input)`);
	to = { ...to, input: to.input ?? from.output };
	const sameSource = (other) => (isVariableSource(from) ? other.variable === from.variable : !isVariableSource(other) && other.node === from.node && other.output === from.output && other.field === from.field);
	const same = Object.values(document.edges).some((edge) => sameSource(edge.from) && edge.to.node === to.node && edge.to.input === to.input);
	if (same || from.node === to.node) return { name: "connect", operations: [] };
	return { name: "connect", operations: withEdgeOrder(document, [insert(["edges", id], reference ? { from, to, reference: true } : { from, to })]) };
}

// Several connections as one transaction, each made as `connect` makes it, in turn: one into an
// input another of them has just fed goes after it.
export function connectEach(document, connections) {
	const operations = [];
	for (const connection of connections) {
		const made = connect(document, connection).operations;
		document = applyTransaction(document, { operations: made });
		operations.push(...made);
	}
	return { name: "connect", operations };
}

// Connects every output of node `a` to the input of node `b` with the same name, where both kinds,
// if declared, agree. `ports` lists what the two show ({ outputs } of `a`, { inputs } of `b`),
// outputs only evaluation names included. An input already taken, and not one that collects, is
// left as it is. Returns null when nothing matches.
export function connectMatching(document, components, [a, b], ports, { newId }) {
	if (!a || !b || a === b || !document.nodes[a] || !document.nodes[b]) return null;
	const kind = (id, side, port) => {
		const declared = components[document.nodes[id].component]?.[side];
		return typeof declared === "object" ? declared[port] : undefined;
	};
	const taken = (input) => !kind(b, "inputs", input)?.collect && Object.values(document.edges).some((edge) => edge.to.node === b && edge.to.input === input);
	const names = ports.outputs
		.filter((name) => name !== undefined && ports.inputs.includes(name) && !taken(name))
		.filter((name) => {
			const [out, into] = [kind(a, "outputs", name)?.kind, kind(b, "inputs", name)?.kind];
			return out === undefined || into === undefined || out === into;
		});
	const { operations } = connectEach(document, names.map((name) => ({ id: newId(), from: { node: a, output: name }, to: { node: b, input: name } })));
	return operations.length ? { name: "connect matching ports", operations } : null;
}

// Makes edges References, or draws them again (`reference` false). Nothing else about an edge changes.
export function setReference(document, ids, reference) {
	const operations = ids
		.filter((id) => document.edges[id] && !document.edges[id].reference !== !reference)
		.map((id) => (reference ? insert(["edges", id, "reference"], true) : remove(["edges", id, "reference"])));
	return { name: reference ? "make reference" : "draw as edge", operations };
}

// An Expression (ADR 0029) into `to` ({ node, input }), replacing every edge feeding it, as one
// Transaction. Text that doesn't parse is refused, so it is never stored. The Expression takes the
// order key of the first edge it replaces, so a collecting input keeps its order.
export function setExpression(document, { id, to, expression }) {
	refuseUnparsed(expression);
	if (!to?.node || to.input === undefined) throw new Error("an Expression needs its target node and input (to.node, to.input)");
	const feeding = orderedEdges(document.edges).filter(([, edge]) => edge.to.node === to.node && edge.to.input === to.input);
	const order = feeding[0]?.[1].order;
	const edge = { from: { expression }, to: { node: to.node, input: to.input }, reference: true, ...(order !== undefined && { order }) };
	const removed = removeEdges(document, feeding.map(([edgeId]) => edgeId)).operations;
	return { name: "set expression", operations: [...removed, ...withEdgeOrder(applyTransaction(document, { operations: removed }), [insert(["edges", id], edge)])] };
}

// A new text for the Expression on edge `id`. Text that doesn't parse is refused.
export function editExpression(document, id, expression) {
	refuseUnparsed(expression);
	const edge = document.edges[id];
	if (!edge || !isExpressionSource(edge.from)) throw new Error(`edge "${id}" isn't an Expression`);
	return { name: "edit expression", operations: edge.from.expression === expression ? [] : [set(["edges", id, "from", "expression"], expression)] };
}

function refuseUnparsed(expression) {
	const error = expressionError(expression);
	if (error) throw new Error(`the expression doesn't parse: ${error.message}${error.at !== undefined ? ` (at ${error.at})` : ""}`);
}

// Mutes edges, or unmutes them when all are muted already. A muted edge stays in the Document but
// evaluates as no connection.
export function muteEdges(document, ids) {
	const edges = ids.filter((id) => document.edges[id]);
	const unmute = edges.length > 0 && edges.every((id) => document.edges[id].muted);
	const operations = edges.filter((id) => !document.edges[id].muted !== unmute).map((id) => (unmute ? remove(["edges", id, "muted"]) : insert(["edges", id, "muted"], true)));
	return { name: unmute ? "unmute connections" : "mute connections", operations };
}

export function muteHandles(document, ids, marksEdge = carriesMarks) {
	const edges = ids.filter((id) => document.edges[id]);
	const muted = (id) => handlesMuted(document.edges[id], marksEdge(document.edges[id]));
	const unmute = edges.length > 0 && edges.every(muted);
	const operations = edges.filter((id) => muted(id) === unmute).map((id) => {
		const edge = document.edges[id];
		const path = ["edges", id, "handlesMuted"];
		if (unmute === marksEdge(edge)) return remove(path);
		return Object.hasOwn(edge, "handlesMuted") ? set(path, !unmute) : insert(path, !unmute);
	});
	return { name: unmute ? "unmute Handles" : "mute Handles", operations };
}

// Lets nodes pass through, or stops that when all of them do already. A node passing through skips
// its transform and hands on what it receives (see passThrough in /core/evaluate.js).
export function passThroughNodes(document, ids) {
	const nodes = ids.filter((id) => document.nodes[id]);
	const off = nodes.length > 0 && nodes.every((id) => document.nodes[id].passThrough);
	const operations = nodes.filter((id) => !document.nodes[id].passThrough !== off).map((id) => (off ? remove(["nodes", id, "passThrough"]) : insert(["nodes", id, "passThrough"], true)));
	return { name: off ? "stop passing through" : "pass through", operations };
}

// Ties edges together at (x, y). `crossings[edgeId]` is the index in that edge's tie list to insert at
// (the stretch of its route the tie line crossed); without it the tie goes last. Into a tie that exists
// already (`id` in `document.ties`) only membership changes, and an edge already in it is skipped.
export function tieEdges(document, edgeIds, { id, x, y, crossings = {} }) {
	const existing = Boolean(document.ties?.[id]);
	const name = existing ? "add to tie" : "tie edges";
	const edges = edgeIds.filter((edgeId) => document.edges[edgeId] && !document.edges[edgeId].ties?.includes(id));
	if (edges.length === 0) return { name, operations: [] };
	const operations = [];
	if (!existing) operations.push(...insertTies(document, { [id]: { x, y } }));
	for (const edgeId of edges) {
		const list = document.edges[edgeId].ties;
		if (!list) operations.push(insert(["edges", edgeId, "ties"], [id]));
		else operations.push(insert(["edges", edgeId, "ties", rawIndex(document, list, crossings[edgeId])], id));
	}
	return { name, operations };
}

// The operations that add `ties` to the Document: one insert each, or the whole map when it has none yet.
function insertTies(document, ties) {
	const entries = Object.entries(ties);
	if (!entries.length) return [];
	return document.ties ? entries.map(([id, tie]) => insert(["ties", id], tie)) : [insert(["ties"], ties)];
}

// The operation that leaves `edge` on the ties of its list not in `removing`, or none at all.
function withoutTies(edgeId, edge, removing) {
	const staying = edge.ties.filter((tie) => !removing.has(tie));
	return staying.length ? set(["edges", edgeId, "ties"], staying) : remove(["edges", edgeId, "ties"]);
}

// `stretch` counts the live ties (those in the Document) before the new one; the index in the raw list
// is where the next live tie sits, so a dangling id in the list doesn't shift the new tie.
function rawIndex(document, list, stretch) {
	if (stretch === undefined) return list.length;
	const live = list.map((tie, at) => (document.ties?.[tie] ? at : -1)).filter((at) => at >= 0);
	return live[Math.max(0, stretch)] ?? list.length;
}

// Takes one edge out of one tie's list (the edge goes on without that tie); a tie nothing else holds goes too.
export function untieEdge(document, edgeId, tieId) {
	const list = document.edges[edgeId]?.ties;
	if (!list?.includes(tieId)) return { name: "untie edge", operations: [] };
	const operations = [withoutTies(edgeId, document.edges[edgeId], new Set([tieId]))];
	return { name: "untie edge", operations: [...operations, ...emptiedTies(document, operations)] };
}

export function moveTies(document, ids, dx, dy) {
	const operations = ids
		.filter((id) => document.ties?.[id])
		.flatMap((id) => [set(["ties", id, "x"], document.ties[id].x + dx), set(["ties", id, "y"], document.ties[id].y + dy)]);
	return { name: "move ties", operations };
}

// Deleting ties takes them out of every edge's list; the edges stay, drawn without them.
export function removeTies(document, ids) {
	const removing = new Set(ids.filter((id) => document.ties?.[id]));
	const operations = [];
	for (const [id, edge] of Object.entries(document.edges)) {
		if (!edge.ties?.some((tie) => removing.has(tie))) continue;
		operations.push(withoutTies(id, edge, removing));
	}
	for (const id of removing) operations.push(remove(["ties", id]));
	return { name: "delete ties", operations };
}

// The Handle edges (ADR 0008) at nodes of `component`: out of their `handle` output or into their
// `handle` input. A Document drops them when it updates `component` to a version whose Handles
// travel with its marks instead (ADR 0028).
export function handleEdgesOf(document, component) {
	const nodes = new Set(Object.entries(document.nodes ?? {}).filter(([, node]) => node.component === component).map(([id]) => id));
	return Object.entries(document.edges ?? {})
		.filter(([, edge]) => (nodes.has(edge.from?.node) && edge.from.output === "handle") || (nodes.has(edge.to?.node) && edge.to.input === "handle"))
		.map(([id]) => id);
}

export function removeEdges(document, ids) {
	const operations = ids.map((id) => remove(["edges", id]));
	return { name: "delete edges", operations: [...operations, ...emptiedTies(document, operations)] };
}

// A cluster is a labelled set of nodes the Board draws a box around. A node is in at most one cluster,
// so grouping takes nodes out of any cluster they were in.
export function groupNodes(document, ids, { id, label = "Group" }) {
	const cluster = { label, nodes: [...ids] };
	const operations = [...leaveClusters(document, new Set(ids))];
	operations.push(document.clusters ? insert(["clusters", id], cluster) : insert(["clusters"], { [id]: cluster }));
	return { name: "group nodes", operations };
}

// A node's id is its name (GLOSSARY.md, Node). Renaming rewrites the node's key and every mention of
// it: both ends of every edge (References too, so one that named `newId` while it was missing starts
// working) and its cluster. Ties live on edges and so come along. The node keeps its place in the
// Document's node order: the nodes after it are taken out and put back behind the new key, so undo
// restores that order too. Refuses a name that is empty, contains ".", or is taken; the transaction
// carries `rename` so the server can move each viewer's View state (ADR 0002) with it.
export function renameNode(document, id, newId) {
	if (!(id in document.nodes)) throw new Error(`no node "${id}"`);
	newId = String(newId).trim();
	if (newId === "") throw new Error("a name can't be empty");
	if (newId.includes(".")) throw new Error('a name can\'t contain "."');
	if (newId === id) return { name: "rename node", operations: [] };
	if (newId in document.nodes) throw new Error(`the name "${newId}" is taken`);
	const order = Object.keys(document.nodes);
	const behind = order.slice(order.indexOf(id));
	const operations = [
		...behind.map((key) => remove(["nodes", key])).reverse(),
		...behind.map((key) => insert(["nodes", key === id ? newId : key], document.nodes[key])),
	];
	for (const [edgeId, edge] of Object.entries(document.edges)) {
		if (edge.from.node === id) operations.push(set(["edges", edgeId, "from", "node"], newId));
		if (isExpressionSource(edge.from)) {
			const text = movedSource(edge.from, { [id]: newId }).expression;
			if (text !== edge.from.expression) operations.push(set(["edges", edgeId, "from", "expression"], text));
		}
		if (edge.to.node === id) operations.push(set(["edges", edgeId, "to", "node"], newId));
	}
	for (const [clusterId, cluster] of Object.entries(document.clusters ?? {})) {
		if (cluster.nodes.includes(id)) operations.push(set(["clusters", clusterId, "nodes"], cluster.nodes.map((node) => (node === id ? newId : node))));
	}
	return { name: "rename node", operations, rename: { from: id, to: newId } };
}

// A collecting input gathers its values in edge order: each edge's `order` key (/core/edge-order.js).
// Putting the listed edges (all the edges into one input) in a new order changes as few keys as it
// can; dragging one edge to a new place changes only its own.
export function reorderEdges(document, ids) {
	return { name: "reorder connections", operations: orderEdges(document, ids) };
}

// Ungrouping dissolves every cluster that holds one of the nodes; the nodes stay where they are.
export function ungroupNodes(document, ids) {
	const selected = new Set(ids);
	const operations = Object.entries(document.clusters ?? {})
		.filter(([, cluster]) => cluster.nodes.some((node) => selected.has(node)))
		.map(([id]) => remove(["clusters", id]));
	return { name: "ungroup nodes", operations };
}

// The removals of the ties that `operations` leave with no edge: a tie some edge held in `document`
// and none holds once they are applied. Every edit that removes or rebuilds edges adds these to its
// own operations, so a tie never outlives its last edge, and one undo brings both back.
function emptiedTies(document, operations) {
	const ties = Object.keys(document.ties ?? {});
	if (!ties.length) return [];
	const held = (doc) => new Set(Object.values(doc.edges).flatMap((edge) => edge.ties ?? []));
	const before = held(document);
	const after = held(applyTransaction(document, { operations }));
	return ties.filter((id) => before.has(id) && !after.has(id)).map((id) => remove(["ties", id]));
}

function leaveClusters(document, leaving) {
	return Object.entries(document.clusters ?? {}).flatMap(([id, cluster]) => {
		const staying = cluster.nodes.filter((node) => !leaving.has(node));
		if (staying.length === cluster.nodes.length) return [];
		return staying.length ? [set(["clusters", id, "nodes"], staying)] : [remove(["clusters", id])];
	});
}

// A clipboard is plain data: the copied nodes, the edges between them, and the ties those edges hold.
// A Reference into a copied node comes along even when its source is outside the copy (ADR 0011).
export function copyNodes(document, ids) {
	const copying = new Set(ids);
	const nodes = Object.fromEntries(ids.map((id) => [id, structuredClone(document.nodes[id])]));
	const edges = Object.values(document.edges)
		.filter((edge) => copying.has(edge.to.node) && (copying.has(edge.from.node) || edge.reference))
		.map((edge) => structuredClone(edge));
	const clipboard = { nodes, edges };
	const held = [...new Set(edges.flatMap((edge) => edge.ties ?? []))].filter((tie) => document.ties?.[tie]);
	if (held.length) clipboard.ties = Object.fromEntries(held.map((tie) => [tie, structuredClone(document.ties[tie])]));
	return clipboard;
}

// Gives each tie in `ties` a fresh id, offset by (dx, dy), and returns the renaming with the operations
// that insert them. `taken` holds the ids already in use in the Document's ties.
function cloneTies(document, ties, { dx, dy, newId }) {
	const renamed = {};
	const fresh = {};
	const taken = { ...document.ties };
	for (const [old, tie] of Object.entries(ties)) {
		renamed[old] = unused(taken, newId);
		taken[renamed[old]] = true;
		fresh[renamed[old]] = { ...structuredClone(tie), x: tie.x + dx, y: tie.y + dy };
	}
	return { renamed, operations: insertTies(document, fresh) };
}

// A copy of `edge` on the cloned ties only: an id with no clone (it was dangling) is dropped.
const retied = (edge, renamed) => {
	const { ties, ...rest } = structuredClone(edge);
	const kept = (ties ?? []).filter((tie) => tie in renamed).map((tie) => renamed[tie]);
	return kept.length ? { ...rest, ties: kept } : rest;
};

// Pastes a clipboard offset by (dx, dy). Returns the transaction and the new nodes' ids, in clipboard order.
// Ties come in as new ties, so a pasted edge never points at a tie of the Document it was copied from.
export function pasteNodes(document, { nodes, edges, ties = {} }, { dx, dy, newId }) {
	const renamed = {};
	const operations = [];
	const cloned = cloneTies(document, ties, { dx, dy, newId });
	operations.push(...cloned.operations);
	for (const [old, node] of Object.entries(nodes)) {
		renamed[old] = unused(document.nodes, newId);
		operations.push(insert(["nodes", renamed[old]], { ...structuredClone(node), x: node.x + dx, y: node.y + dy }));
	}
	for (const edge of edges) {
		const from = movedSource(edge.from, renamed);
		const to = { ...edge.to, node: renamed[edge.to.node] };
		operations.push(insert(["edges", unused(document.edges, newId)], { ...retied(edge, cloned.renamed), from, to }));
	}
	return { transaction: { name: "paste nodes", operations: withEdgeOrder(document, operations) }, ids: Object.values(renamed) };
}

// Duplicates nodes offset by (dx, dy), keeping their connections: an edge between two duplicated
// nodes joins the copies (through copied ties), and an edge to a node left behind is repeated to the
// copy, staying on the original ties so the copy joins their bundle. A Reference belongs to the input
// it fills, so one from a duplicated node into a node left behind is not repeated.
// With `connections: false` only the edges between duplicated nodes are copied: nothing joins a copy
// to a node left behind, References included.
export function duplicateNodes(document, ids, { dx, dy, newId, connections = true }) {
	const duplicating = new Set(ids);
	const renamed = {};
	const operations = [];
	for (const old of ids) {
		const node = document.nodes[old];
		renamed[old] = unused(document.nodes, newId);
		operations.push(insert(["nodes", renamed[old]], { ...structuredClone(node), x: node.x + dx, y: node.y + dy }));
	}
	const inside = (edge) => duplicating.has(edge.from.node) && duplicating.has(edge.to.node);
	const touching = Object.values(document.edges).filter((edge) =>
		connections ? duplicating.has(edge.to.node) || (duplicating.has(edge.from.node) && !edge.reference) : inside(edge),
	);
	const copying = {};
	for (const edge of touching.filter(inside)) for (const tie of edge.ties ?? []) if (document.ties?.[tie]) copying[tie] = document.ties[tie];
	const cloned = cloneTies(document, copying, { dx, dy, newId });
	operations.push(...cloned.operations);
	const taken = { ...document.edges };
	for (const edge of touching) {
		const from = movedSource(edge.from, renamed);
		const to = { ...edge.to, node: renamed[edge.to.node] ?? edge.to.node };
		const id = unused(taken, newId);
		taken[id] = true;
		operations.push(insert(["edges", id], { ...(inside(edge) ? retied(edge, cloned.renamed) : structuredClone(edge)), from, to }));
	}
	return { transaction: { name: "duplicate nodes", operations: withEdgeOrder(document, operations) }, ids: ids.map((old) => renamed[old]) };
}

function unused(taken, newId) {
	let id;
	do id = newId();
	while (id in taken);
	return id;
}

// An edge's source with its nodes renamed by `renamed` ({ old: new }): the node of an output or field,
// or each node an Expression's text refers to. A Variable has no node.
function movedSource(from, renamed) {
	if (isExpressionSource(from)) return { expression: rewriteReferences(from.expression, (ref) => (ref.node !== undefined && renamed[ref.node] ? { ...ref, node: renamed[ref.node] } : ref)) };
	if (isVariableSource(from)) return { ...from };
	return { ...from, node: renamed[from.node] ?? from.node };
}

const set = (path, value) => ({ type: "set", path, value });
const insert = (path, value) => ({ type: "insert", path, value });
const remove = (path) => ({ type: "remove", path });

// Adds an edge, for edits built elsewhere (the `@` search). An edge without an `order` key goes
// last on its input.
export const insertEdge = (document, id, edge) => withEdgeOrder(document, [insert(["edges", id], edge)])[0];
