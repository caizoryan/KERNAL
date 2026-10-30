// The `@` search's model (DOM-free): which sources it offers an input, the edit choosing one sends,
// and the text Escape hands back. A Reference is only made by picking in the search (spec decision
// 13); text is never parsed. Spec: .scratch/references/spec.md.

import { removeEdges } from "./edits.js";

// The kind an input takes: its declaration on the component. "ANY" nodes declare none.
export function inputKind(document, components, { node, input }) {
	const inputs = components[document.nodes[node]?.component]?.inputs;
	return typeof inputs === "object" ? inputs[input]?.kind : undefined;
}

// The nodes the search lists for `target` ({ node, input }), as [{ id, component, outputs }]. `query`
// is what was typed after `@`: the part before a dot matches node ids (case-insensitive substring,
// prefix matches first), the part after narrows the outputs. A node is listed only with at least one
// output of the input's kind, and never to its own input.
export function searchSources(document, components, target, query = "") {
	const kind = inputKind(document, components, target);
	if (kind === undefined) return [];
	const dot = query.indexOf(".");
	const [name, output] = (dot < 0 ? [query, ""] : [query.slice(0, dot), query.slice(dot + 1)]).map((part) => part.toLowerCase());
	const results = [];
	for (const [id, { component }] of Object.entries(document.nodes)) {
		if (id === target.node || !id.toLowerCase().includes(name)) continue;
		const declared = components[component]?.outputs;
		const outputs = Object.entries(typeof declared === "object" ? declared : {})
			.filter(([key, { kind: outputKind }]) => outputKind === kind && key.toLowerCase().includes(output))
			.map(([key]) => key);
		if (outputs.length) results.push({ id, component, outputs });
	}
	const prefix = (result) => result.id.toLowerCase().startsWith(name);
	return [...results.filter(prefix), ...results.filter((result) => !prefix(result))];
}

// The Variables the search lists for `target`, as [{ name }]: named writers whose name contains
// `query` (case-insensitive, prefix matches first), listed before nodes. A Variable carries the kind
// its writer's input is fed (the output's declared kind); one with nothing feeding it yet fits any
// input. A query with a dot is a node search, so lists none.
export function searchVariables(document, components, target, query = "") {
	const kind = inputKind(document, components, target);
	if (kind === undefined || query.includes(".")) return [];
	const name = query.toLowerCase();
	const names = new Set();
	for (const [id, node] of Object.entries(document.nodes)) {
		if (components[node.component]?.relation !== "variable-writer" || !node.data?.name) continue;
		const feeds = Object.values(document.edges).filter((edge) => edge.to.node === id && !edge.muted && edge.from.node in document.nodes);
		const carried = feeds.map((edge) => components[document.nodes[edge.from.node].component]?.outputs?.[edge.from.output]?.kind);
		if (carried.every((other) => other === undefined || other === kind)) names.add(node.data.name);
	}
	const found = [...names].filter((variable) => variable.toLowerCase().includes(name));
	const prefix = (variable) => variable.toLowerCase().startsWith(name);
	return [...found.filter(prefix), ...found.filter((variable) => !prefix(variable))].map((variable) => ({ name: variable }));
}

// One Transaction making `from` ({ node, output } or { variable }) a Reference into `target`, replacing the edges
// feeding it: all of them, or on a collecting input just the ones in `replacing` (the row's edge).
export function pickReference(document, target, from, { id, replacing }) {
	const feeding = Object.entries(document.edges)
		.filter(([edgeId, edge]) => edge.to.node === target.node && edge.to.input === target.input && (!replacing || replacing.includes(edgeId)))
		.map(([edgeId]) => edgeId);
	const insert = { type: "insert", path: ["edges", id], value: { from, to: { node: target.node, input: target.input }, reference: true } };
	return { name: "connect", operations: [...removeEdges(document, feeding).operations, insert] };
}

// Escape leaves the typed query in the field as plain text: the text with `@query` at the caret,
// and the caret after it.
export function escapeText(text, caret, query) {
	return { text: `${text.slice(0, caret)}@${query}${text.slice(caret)}`, caret: caret + 1 + query.length };
}
