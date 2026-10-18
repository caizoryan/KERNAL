// Edits: the Board's gestures turned into transactions ({ name, operations }) against a Document.
// Each multi-node edit is one transaction, so it applies, and undoes, all at once. DOM-free.

export function addNode(document, { id, component, x, y }) {
	return { name: `add ${component}`, operations: [insert(["nodes", id], { component, x, y, data: {} })] };
}

export function moveNodes(document, ids, dx, dy) {
	const operations = ids.flatMap((id) => [
		set(["nodes", id, "x"], document.nodes[id].x + dx),
		set(["nodes", id, "y"], document.nodes[id].y + dy),
	]);
	return { name: "move nodes", operations };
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

// Deleting nodes also deletes every edge touching them and drops them from their clusters.
export function removeNodes(document, ids) {
	const removing = new Set(ids);
	const operations = [];
	for (const [id, edge] of Object.entries(document.edges)) {
		if (removing.has(edge.from.node) || removing.has(edge.to.node)) operations.push(remove(["edges", id]));
	}
	operations.push(...leaveClusters(document, removing));
	for (const id of ids) operations.push(remove(["nodes", id]));
	return { name: "delete nodes", operations };
}

// An edge runs from one node's output to another node's input. Drawing the same edge twice changes nothing.
export function connect(document, { id, from, to }) {
	const same = Object.values(document.edges).some(
		(edge) => edge.from.node === from.node && edge.from.output === from.output && edge.to.node === to.node && edge.to.input === to.input
	);
	if (same || from.node === to.node) return { name: "connect", operations: [] };
	return { name: "connect", operations: [insert(["edges", id], { from, to })] };
}

export function removeEdges(document, ids) {
	return { name: "delete edges", operations: ids.map((id) => remove(["edges", id])) };
}

// A cluster is a labelled set of nodes the Board draws a box around. A node is in at most one cluster,
// so grouping takes nodes out of any cluster they were in.
export function groupNodes(document, ids, { id, label = "Group" }) {
	const cluster = { label, nodes: [...ids] };
	const operations = [...leaveClusters(document, new Set(ids))];
	operations.push(document.clusters ? insert(["clusters", id], cluster) : insert(["clusters"], { [id]: cluster }));
	return { name: "group nodes", operations };
}

// Edge order is the order of the Document's edges, and a collecting input gathers its values in that
// order. Putting the listed edges in a new order takes them out and puts them back one by one, so
// they end up in the order given (after every edge not listed) with their ids and contents intact.
export function reorderEdges(document, ids) {
	const operations = [...ids.map((id) => remove(["edges", id])), ...ids.map((id) => insert(["edges", id], structuredClone(document.edges[id])))];
	return { name: "reorder connections", operations };
}

// Ungrouping dissolves every cluster that holds one of the nodes; the nodes stay where they are.
export function ungroupNodes(document, ids) {
	const selected = new Set(ids);
	const operations = Object.entries(document.clusters ?? {})
		.filter(([, cluster]) => cluster.nodes.some((node) => selected.has(node)))
		.map(([id]) => remove(["clusters", id]));
	return { name: "ungroup nodes", operations };
}

function leaveClusters(document, leaving) {
	return Object.entries(document.clusters ?? {}).flatMap(([id, cluster]) => {
		const staying = cluster.nodes.filter((node) => !leaving.has(node));
		if (staying.length === cluster.nodes.length) return [];
		return staying.length ? [set(["clusters", id, "nodes"], staying)] : [remove(["clusters", id])];
	});
}

// A clipboard is plain data: the copied nodes, and only the edges between them.
export function copyNodes(document, ids) {
	const copying = new Set(ids);
	const nodes = Object.fromEntries(ids.map((id) => [id, structuredClone(document.nodes[id])]));
	const edges = Object.values(document.edges)
		.filter((edge) => copying.has(edge.from.node) && copying.has(edge.to.node))
		.map((edge) => structuredClone(edge));
	return { nodes, edges };
}

// Pastes a clipboard offset by (dx, dy). Returns the transaction and the new nodes' ids, in clipboard order.
export function pasteNodes(document, { nodes, edges }, { dx, dy, newId }) {
	const renamed = {};
	const operations = [];
	for (const [old, node] of Object.entries(nodes)) {
		renamed[old] = unused(document.nodes, newId);
		operations.push(insert(["nodes", renamed[old]], { ...structuredClone(node), x: node.x + dx, y: node.y + dy }));
	}
	for (const edge of edges) {
		const from = { ...edge.from, node: renamed[edge.from.node] };
		const to = { ...edge.to, node: renamed[edge.to.node] };
		operations.push(insert(["edges", unused(document.edges, newId)], { ...edge, from, to }));
	}
	return { transaction: { name: "paste nodes", operations }, ids: Object.values(renamed) };
}

// Duplicates nodes offset by (dx, dy), keeping their connections: an edge between two duplicated
// nodes joins the copies, and an edge to a node left behind is repeated to the copy.
export function duplicateNodes(document, ids, { dx, dy, newId }) {
	const duplicating = new Set(ids);
	const renamed = {};
	const operations = [];
	for (const old of ids) {
		const node = document.nodes[old];
		renamed[old] = unused(document.nodes, newId);
		operations.push(insert(["nodes", renamed[old]], { ...structuredClone(node), x: node.x + dx, y: node.y + dy }));
	}
	const taken = { ...document.edges };
	for (const edge of Object.values(document.edges)) {
		if (!duplicating.has(edge.from.node) && !duplicating.has(edge.to.node)) continue;
		const from = { ...edge.from, node: renamed[edge.from.node] ?? edge.from.node };
		const to = { ...edge.to, node: renamed[edge.to.node] ?? edge.to.node };
		const id = unused(taken, newId);
		taken[id] = true;
		operations.push(insert(["edges", id], { ...structuredClone(edge), from, to }));
	}
	return { transaction: { name: "duplicate nodes", operations }, ids: ids.map((old) => renamed[old]) };
}

function unused(taken, newId) {
	let id;
	do id = newId();
	while (id in taken);
	return id;
}

const set = (path, value) => ({ type: "set", path, value });
const insert = (path, value) => ({ type: "insert", path, value });
const remove = (path) => ({ type: "remove", path });
