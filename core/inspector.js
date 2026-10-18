// The Inspector's model (DOM-free): what the Inspector shows for the selected nodes, and the edit
// a change to one of its rows turns into.
//
// inspect() gives one entry per field, matched on name plus kind across the selection, in
// first-seen schema order: { name, kind, field, rows }. `field` is the first node's declaration
// (range, step, options). Each row is { value, nodes, wired }: nodes holding equal values (deep
// equality) share a row; wired and unwired nodes never share one. A wired row's value is what the
// node receives over its edge. Hidden fields are left out.

import { withDefaults } from "./evaluate.js";

export function inspect(document, components, selection, results = {}) {
	const entries = new Map();
	for (const id of selection) {
		const node = document.nodes[id];
		const schema = components[node?.component]?.schema;
		if (!schema) continue;
		const data = withDefaults(schema, node.data);
		const wired = results[id]?.wired ?? [];
		for (const [name, field] of Object.entries(schema)) {
			if (field.hidden) continue;
			const key = `${name}\0${field.kind}`;
			if (!entries.has(key)) entries.set(key, { name, kind: field.kind, field, rows: [] });
			const isWired = wired.includes(name);
			const value = isWired ? results[id].inputs?.[name] : data[name];
			const { rows } = entries.get(key);
			const row = rows.find((other) => other.wired === isWired && equal(other.value, value));
			if (row) row.nodes.push(id);
			else rows.push({ value, nodes: [id], wired: isWired });
		}
	}
	return [...entries.values()];
}

// The edges feeding each collecting input of the selected nodes that has more than one, in the order
// the input gathers them: [{ node, input, edges: [{ id, from }] }]. Reordering them reorders what the
// node receives (a Frame draws its marks in this order).
export function connections(document, components, selection) {
	const lists = [];
	for (const node of selection) {
		const inputs = components[document.nodes[node]?.component]?.inputs ?? {};
		for (const [input, declaration] of Object.entries(inputs)) {
			if (!declaration.collect) continue;
			const edges = Object.entries(document.edges)
				.filter(([, edge]) => edge.to.node === node && edge.to.input === input && edge.from.node in document.nodes)
				.map(([id, edge]) => ({ id, from: edge.from }));
			if (edges.length > 1) lists.push({ node, input, edges });
		}
	}
	return lists;
}

// One transaction setting `field` to `value` on every listed node: a stored field is set, one
// not yet stored (still at its default) is inserted.
export function setField(document, nodes, field, value) {
	const operations = nodes
		.filter((id) => document.nodes[id])
		.map((id) => ({
			type: field in document.nodes[id].data ? "set" : "insert",
			path: ["nodes", id, "data", field],
			value,
		}));
	return { name: `set ${field}`, operations };
}

function equal(a, b) {
	if (Object.is(a, b)) return true;
	if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
	if (Array.isArray(a) !== Array.isArray(b)) return false;
	const keys = Object.keys(a);
	return keys.length === Object.keys(b).length && keys.every((key) => key in b && equal(a[key], b[key]));
}
