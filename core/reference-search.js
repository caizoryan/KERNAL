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

// One Transaction making `from` ({ node, output }) a Reference into `target`, replacing the edges
// feeding it: all of them, or on a collecting input just the ones in `replacing` (the row's edge;
// none for its empty row, which only adds one at the end). The Reference takes the place of the
// first edge it replaces, so a row rewired keeps its position in the order the input gathers.
export function pickReference(document, target, from, { id, replacing }) {
	const feeding = Object.entries(document.edges).filter(([, edge]) => edge.to.node === target.node && edge.to.input === target.input);
	const replaced = feeding.filter(([edgeId]) => !replacing || replacing.includes(edgeId));
	const insert = { type: "insert", path: ["edges", id], value: { from, to: { node: target.node, input: target.input }, reference: true } };
	const operations = [...removeEdges(document, replaced.map(([edgeId]) => edgeId)).operations, insert];
	// Edges are ordered by insertion, so those that followed the replaced one go in again after it.
	const first = feeding.findIndex(([edgeId]) => replacing?.includes(edgeId));
	if (first >= 0) {
		for (const [edgeId, edge] of feeding.slice(first)) {
			if (replacing.includes(edgeId)) continue;
			operations.push({ type: "remove", path: ["edges", edgeId] }, { type: "insert", path: ["edges", edgeId], value: structuredClone(edge) });
		}
	}
	return { name: "connect", operations };
}

// Escape leaves the typed query in the field as plain text: the text with `@query` at the caret,
// and the caret after it.
export function escapeText(text, caret, query) {
	return { text: `${text.slice(0, caret)}@${query}${text.slice(caret)}`, caret: caret + 1 + query.length };
}
