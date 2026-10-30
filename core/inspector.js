// The Inspector's model (DOM-free): what the Inspector shows for the selected nodes, and the edit
// a change to one of its rows turns into.
//
// inspect() gives one entry per field, matched on name plus kind across the selection, in
// first-seen schema order: { name, kind, group, field, rows }. `field` is the first node's declaration
// (range, step, options) and `group` its optional `group` (null without one). Each row is { value, nodes, wired }: nodes holding equal values (deep
// equality) share a row; wired and unwired nodes never share one. A wired row's value is what the
// node receives over its edge, and it also names that edge's `source` (the chip text, "@node.output"
// or "@variable"), whether it is a `reference`, and the `edges` feeding it, one per node. Rows of
// different sources never share. A broken Reference is no wiring: its row is unwired, holds the node's own
// value and carries `source`, `reference`, `edges` and the `broken` reason (`missing` or `kind`). Hidden fields are left out.

import { isVariableSource, withDefaults } from "./evaluate.js";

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
			// A broken Reference isn't wired: the row keeps the node's own value and shows the chip in red.
			const found = inputEdges(document, id, name, results[id]?.broken);
			const broken = isWired ? undefined : found.broken;
			const edge = isWired ? found.honoured : broken ? found.brokenEdge : null;
			const { source, reference } = edge ? describeEdge(edge) : {};
			const row = rows.find((other) => other.wired === isWired && other.source === source && other.reference === reference && other.broken === broken?.reason && equal(other.value, value));
			if (row) {
				row.nodes.push(id);
				if (edge) row.edges.push(edge[0]);
			} else if (broken) rows.push({ value, nodes: [id], wired: false, source, reference, edges: [edge[0]], broken: broken.reason });
			else rows.push(isWired ? { value, nodes: [id], wired: true, source, reference, edges: [edge?.[0]].filter(Boolean) } : { value, nodes: [id], wired: false });
		}
	}
	return [...entries.values()];
}

// The edges a node's input shows, as [id, edge]: `honoured`, the last unmuted one that isn't a
// broken Reference (what evaluation delivers), and the last broken Reference into it (`broken`, with
// its reason, and `brokenEdge`). `brokenList` is the node's `broken` list from the results.
function inputEdges(document, node, input, brokenList = []) {
	const honoured = Object.entries(document.edges).filter(([id, edge]) => edge.to.node === node && edge.to.input === input && !edge.muted && !brokenList.some((other) => other.edge === id)).at(-1) ?? null;
	const broken = brokenList.findLast((other) => other.input === input && document.edges[other.edge]);
	return { honoured, broken, brokenEdge: broken ? [broken.edge, document.edges[broken.edge]] : null };
}

// What a row or connection says about an edge: its id, `from`, chip text and whether it's a Reference,
// and the reason it is broken if it is (from the node's `broken` list).
const describeEdge = ([id, edge], brokenList = []) => ({ id, from: edge.from, source: sourceLabel(edge.from), reference: !!edge.reference, broken: brokenList.find((other) => other.edge === id)?.reason });

export const sourceLabel = (from) => (isVariableSource(from) ? `@${from.variable}` : `@${from.node}.${from.output}`);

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
// receives); any other lists only the edge evaluation honours, if any. `source` is the chip text and
// `broken` the reason a Reference isn't live (see evaluate's `broken`), undefined otherwise.
export function connections(document, components, selection, results = {}) {
	const lists = [];
	for (const node of selection) {
		const component = components[document.nodes[node]?.component];
		const inputs = component?.inputs;
		if (typeof inputs !== "object") continue;
		const fields = Object.entries(component.schema ?? {}).filter(([, field]) => !field.hidden).map(([name]) => name);
		for (const [input, declaration] of Object.entries(inputs)) {
			const collect = !!declaration.collect;
			const broken = results[node]?.broken ?? [];
			// A broken Reference stays in its row, shown with its reason, but a non-collecting input
			// lists it only while nothing else feeds it.
			const shown = inputEdges(document, node, input, broken);
			const into = collect
				? Object.entries(document.edges).filter(([, edge]) => edge.to.node === node && edge.to.input === input)
				: [shown.honoured ?? shown.brokenEdge].filter(Boolean);
			if (fields.includes(input) && !(collect && into.length > 1)) continue;
			const edges = into.map((entry) => describeEdge(entry, broken));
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
