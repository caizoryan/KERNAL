// The Inspector's model (DOM-free): what the Inspector shows for the selected nodes, and the edit
// a change to one of its rows turns into.
//
// inspect() gives one entry per field, matched on name plus kind across the selection, in
// first-seen schema order: { name, kind, group, field, rows }. `field` is the first node's declaration
// (range, step, options) and `group` its optional `group` (null without one). Each row is { value, nodes, wired }: nodes holding equal values (deep
// equality) share a row; wired and unwired nodes never share one. A wired row's value is what the
// node receives over its edge, and it also names that edge's `source` (the chip text, "@node.output"
// or "@variable"), whether it is a `reference`, and the `edges` feeding it, one per node. Rows of
// different sources never share. Hidden fields are left out.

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
			if (!entries.has(key)) entries.set(key, { name, kind: field.kind, group: field.group ?? null, field, rows: [] });
			const isWired = wired.includes(name);
			const value = isWired ? results[id].inputs?.[name] : data[name];
			const { rows } = entries.get(key);
			const edge = isWired ? feeding(document, id, name) : null;
			const source = edge ? label(edge[1].from) : undefined;
			const reference = edge ? !!edge[1].reference : undefined;
			const row = rows.find((other) => other.wired === isWired && other.source === source && other.reference === reference && equal(other.value, value));
			if (row) {
				row.nodes.push(id);
				if (edge) row.edges.push(edge[0]);
			} else rows.push(isWired ? { value, nodes: [id], wired: true, source, reference, edges: [edge?.[0]].filter(Boolean) } : { value, nodes: [id], wired: false });
		}
	}
	return [...entries.values()];
}

// The edge (as [id, edge]) feeding a node's input that evaluation honours: the last unmuted one.
function feeding(document, node, input) {
	return Object.entries(document.edges).filter(([, edge]) => edge.to.node === node && edge.to.input === input && !edge.muted).at(-1) ?? null;
}

const label = (from) => (from.variable !== undefined ? `@${from.variable}` : `@${from.node}.${from.output}`);

// inspect()'s entries as sections the Inspector shows under foldable headers: [{ group, entries }].
// Ungrouped entries come first in one section with group null (shown without a header), then each
// group in the order its first field appears. Entries keep their order within a section.
export function groups(entries) {
	const sections = new Map([[null, []]]);
	for (const entry of entries) {
		if (!sections.has(entry.group)) sections.set(entry.group, []);
		sections.get(entry.group).push(entry);
	}
	return [...sections].filter(([, entries]) => entries.length).map(([group, entries]) => ({ group, entries }));
}

// The sources of the selected nodes' inputs the Inspector lists as rows of their own, in the
// order each node declares them: [{ node, input, kind, collect, edges: [{ id, from, source, reference }] }].
// That is every input without a field (`marks`, `handle`), fed or not, plus a collecting input with
// a field once it gathers more than one edge. A collecting input lists all its edges in the order it
// gathers them (a Frame draws its marks in this order, so reordering them reorders what the node
// receives); any other lists only the edge evaluation honours, if any. `source` is the chip text.
export function connections(document, components, selection) {
	const lists = [];
	for (const node of selection) {
		const component = components[document.nodes[node]?.component];
		const inputs = component?.inputs;
		if (typeof inputs !== "object") continue;
		const fields = Object.entries(component.schema ?? {}).filter(([, field]) => !field.hidden).map(([name]) => name);
		for (const [input, declaration] of Object.entries(inputs)) {
			const collect = !!declaration.collect;
			const found = collect
				? Object.entries(document.edges).filter(([, edge]) => edge.to.node === node && edge.to.input === input && (edge.from.variable !== undefined || edge.from.node in document.nodes))
				: [feeding(document, node, input)].filter(Boolean);
			if (fields.includes(input) && !(collect && found.length > 1)) continue;
			const edges = found.map(([id, edge]) => ({ id, from: edge.from, source: label(edge.from), reference: !!edge.reference }));
			lists.push({ node, input, kind: declaration.kind, collect, edges });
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
