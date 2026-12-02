// Graph edits: gestures turned into transactions ({ name, operations }) against a Document. Each is one
// transaction, so it applies, and undoes, all at once. DOM-free; ids come from an idAllocator.

import { set, insert, remove } from "./operations.js";
import { withEdgeOrder } from "./edge-order.js";
import { expressionReferences, isExpressionSource, rewriteReferences } from "./expression.js";

const has = (object, key) => Object.hasOwn(object ?? {}, key);

// A function handing out ids not in `taken` (an object or Set of ids) and never the same one twice.
// `generate()` makes candidates; by default a short random suffix.
export function idAllocator(taken = {}, generate = () => Math.random().toString(36).slice(2, 10)) {
	const used = new Set(taken instanceof Set ? taken : Object.keys(taken));
	return (prefix = "") => {
		let id;
		do id = prefix + generate();
		while (used.has(id));
		used.add(id);
		return id;
	};
}

// An edge source with node ids renamed through `renamed` ({ old: new }): the node of a Wire, or every
// node an Expression refers to.
export function movedSource(from, renamed) {
	if (isExpressionSource(from)) {
		return { expression: rewriteReferences(from.expression, (ref) => (ref.node !== undefined && has(renamed, ref.node) ? { ...ref, node: renamed[ref.node] } : ref)) };
	}
	return { ...from, node: has(renamed, from.node) ? renamed[from.node] : from.node };
}

// Re-identifies a set of nodes and the edges among them, for paste, duplicate and group. `nodes`
// ({ id: node }) and `edges` ({ id: edge }) are copied with fresh ids from `alloc`; every edge end and
// every Expression inside a copied node's edges that names a copied node follows the renaming, a
// `container` follows it if its Container was copied too (else it is dropped), and nodes move by (dx, dy).
// Returns { nodes, edges, renamed: { oldNode: newNode } }, ready to insert. Nothing in the input changes.
export function remapGraph({ nodes, edges = {} }, alloc, { dx = 0, dy = 0 } = {}) {
	const renamed = Object.fromEntries(Object.keys(nodes).map((id) => [id, alloc()]));
	const outNodes = {};
	for (const [id, node] of Object.entries(nodes)) {
		const { container, ...rest } = structuredClone(node);
		const copy = { ...rest, x: (node.x ?? 0) + dx, y: (node.y ?? 0) + dy };
		if (container !== undefined && has(renamed, container)) copy.container = renamed[container];
		outNodes[renamed[id]] = copy;
	}
	const outEdges = {};
	for (const [id, edge] of Object.entries(edges)) {
		if (!has(renamed, edge.to?.node)) continue;
		outEdges[alloc()] = { ...structuredClone(edge), from: movedSource(structuredClone(edge.from), renamed), to: { ...edge.to, node: renamed[edge.to.node] } };
	}
	return { nodes: outNodes, edges: outEdges, renamed };
}

// A clipboard: the copied nodes and the edges into them. An edge from a node left behind comes along
// (it keeps pointing at the original); an Expression naming a node left behind keeps its text.
export function copyNodes(document, ids) {
	const copying = new Set(ids);
	return {
		nodes: Object.fromEntries(ids.map((id) => [id, structuredClone(document.nodes[id])])),
		edges: Object.fromEntries(Object.entries(document.edges).filter(([, edge]) => copying.has(edge.to.node)).map(([id, edge]) => [id, structuredClone(edge)])),
	};
}

const insertAll = (document, remapped) =>
	withEdgeOrder(document, [...Object.entries(remapped.nodes).map(([id, node]) => insert(["nodes", id], node)), ...Object.entries(remapped.edges).map(([id, edge]) => insert(["edges", id], edge))]);

// Pastes a clipboard offset by (dx, dy). `alloc` must be an idAllocator over the nodes and edges ids.
export function pasteNodes(document, clipboard, { dx = 0, dy = 0, alloc = idAllocator({ ...document.nodes, ...document.edges }) } = {}) {
	const remapped = remapGraph(clipboard, alloc, { dx, dy });
	return { transaction: { name: "paste nodes", operations: insertAll(document, remapped) }, ids: Object.values(remapped.renamed) };
}

// Duplicates nodes: edges between copies join the copies; edges into duplicated nodes from outside are
// repeated (unless `connections: false`).
export function duplicateNodes(document, ids, { dx = 0, dy = 0, connections = true, alloc = idAllocator({ ...document.nodes, ...document.edges }) } = {}) {
	const clip = copyNodes(document, ids);
	if (!connections) {
		const inside = new Set(ids);
		clip.edges = Object.fromEntries(Object.entries(clip.edges).filter(([, edge]) => !isExpressionSource(edge.from) && inside.has(edge.from.node)));
	}
	const remapped = remapGraph(clip, alloc, { dx, dy });
	return { transaction: { name: "duplicate nodes", operations: insertAll(document, remapped) }, ids: ids.map((id) => remapped.renamed[id]) };
}

// The operations that make every Wire and Expression Reference to a node in `mapping` ({ old: new })
// point at the new node instead. Edges targeting a node in `except` are left alone. Used by rename,
// replace and merge, so Expressions in unaffected nodes keep working.
export function retargetReferences(document, mapping, { except = [] } = {}) {
	const operations = [];
	for (const [edgeId, edge] of Object.entries(document.edges)) {
		if (except.includes(edge.to.node)) continue;
		if (isExpressionSource(edge.from)) {
			const text = movedSource(edge.from, mapping).expression;
			if (text !== edge.from.expression) operations.push(set(["edges", edgeId, "from", "expression"], text));
		} else if (has(mapping, edge.from.node)) operations.push(set(["edges", edgeId, "from", "node"], mapping[edge.from.node]));
	}
	return operations;
}

// A node's id is its name. Renaming rewrites the node's key (keeping node order), both ends of every
// edge, References in Expressions (one naming `newId` while it was missing starts working), and the
// `container` field of its members. Carries `rename` so View state can follow.
export function renameNode(document, id, newId) {
	if (!has(document.nodes, id)) throw new Error(`no node "${id}"`);
	newId = String(newId).trim();
	if (newId === "") throw new Error("a name can't be empty");
	if (/[.\s]/.test(newId)) throw new Error("a name can't contain \".\" or spaces");
	if (newId === id) return { name: "rename node", operations: [] };
	if (has(document.nodes, newId)) throw new Error(`the name "${newId}" is taken`);
	const order = Object.keys(document.nodes);
	const behind = order.slice(order.indexOf(id));
	const operations = [
		...behind.map((key) => remove(["nodes", key])).reverse(),
		...behind.map((key) => insert(["nodes", key === id ? newId : key], document.nodes[key])),
		...retargetReferences(document, { [id]: newId }),
	];
	for (const [edgeId, edge] of Object.entries(document.edges)) if (edge.to.node === id) operations.push(set(["edges", edgeId, "to", "node"], newId));
	for (const [member, node] of Object.entries(document.nodes)) if (node.container === id) operations.push(set(["nodes", member, "container"], newId));
	return { name: "rename node", operations, rename: { from: id, to: newId } };
}

// Replaces (`merge: false`) or merges node `from` into node `into`: edges leaving `from` (and Expressions
// naming it) now read from `into`. With `remove` the node `from` and the edges into it go too.
export function mergeNodes(document, from, into, { remove: drop = true } = {}) {
	// Edges into `into` that read from `from` would become self-loops: they go.
	const loops = Object.entries(document.edges).filter(([, edge]) => edge.to.node === into && (isExpressionSource(edge.from) ? expressionReferences(edge.from.expression).some((r) => r.node === from) : edge.from.node === from)).map(([id]) => id);
	const operations = retargetReferences(document, { [from]: into }, { except: [from] }).filter((op) => !loops.includes(op.path[1]));
	operations.push(...loops.map((id) => remove(["edges", id])));
	if (drop) {
		for (const [edgeId, edge] of Object.entries(document.edges)) if (edge.to.node === from && !loops.includes(edgeId)) operations.push(remove(["edges", edgeId]));
		operations.push(remove(["nodes", from]));
	}
	return { name: "merge nodes", operations };
}

// Removes nodes with every edge touching them (Wires from/to them, any edge into them). Expressions
// that merely name a removed node stay: they fall back to data, and reconnect if the node returns.
export function removeNodes(document, ids) {
	const gone = new Set(ids.filter((id) => document.nodes[id]));
	const operations = [];
	for (const [edgeId, edge] of Object.entries(document.edges)) {
		if (gone.has(edge.to.node) || (!isExpressionSource(edge.from) && gone.has(edge.from.node))) operations.push(remove(["edges", edgeId]));
	}
	for (const id of gone) operations.push(remove(["nodes", id]));
	for (const [id, node] of Object.entries(document.nodes)) if (!gone.has(id) && gone.has(node.container)) operations.push(remove(["nodes", id, "container"]));
	return { name: "remove nodes", operations };
}

// Makes `from` ({ node, output } or { expression }) the only source of an input: removes every edge into
// `to` ({ node, input }) and, unless `from` is null, inserts edge `id`, ordered last.
export function replaceInputEdges(document, to, from, { id } = {}) {
	const operations = Object.entries(document.edges).filter(([, edge]) => edge.to.node === to.node && edge.to.input === to.input).map(([edgeId]) => remove(["edges", edgeId]));
	if (from) {
		const edgeId = id ?? idAllocator(document.edges)("edge-");
		operations.push(...withEdgeOrder({ ...document, edges: Object.fromEntries(Object.entries(document.edges).filter(([k]) => !operations.some((o) => o.path[1] === k))) }, [insert(["edges", edgeId], { from, to: { node: to.node, input: to.input } })]));
	}
	return { name: "connect", operations };
}

// Toggles a boolean flag (`muted`, `passThrough`, `handles`...) on nodes or edges: when all of the listed
// already have it on, turns it off, otherwise turns it on for those that don't. Off removes the field,
// unless `offValue` is given (then it is set to that).
export function toggleFlag(document, collection, ids, flag, { onValue = true, offValue } = {}) {
	const items = ids.filter((id) => has(document[collection], id));
	const isOn = (id) => document[collection][id][flag] === onValue;
	const off = items.length > 0 && items.every(isOn);
	const operations = items.filter((id) => isOn(id) === off).map((id) => {
		const path = [collection, id, flag];
		const value = off ? offValue : onValue;
		if (off && offValue === undefined) return remove(path);
		return has(document[collection][id], flag) ? set(path, value) : insert(path, value);
	});
	return { name: `${off ? "clear" : "set"} ${flag}`, operations };
}
