// The `@` and `#` searches' model (DOM-free): which sources they offer an input (`@` outputs and
// Variables, `#` nodes' fields), the edit choosing one sends, and the text Escape hands back. Inside an
// Expression (ADR 0029) they offer sources of every kind an Expression reads (`kinds`). A Reference is only made by picking in the search (spec decision
// 13); text is never parsed. Spec: .scratch/references/spec.md.

import { insertEdge, removeEdges } from "./edits.js";
import { orderedEdges, orderEdges } from "./edge-order.js";
import { applyTransaction } from "./operations.js";
import { portKind, variableKind } from "./evaluate.js";
import { EXPRESSION_KINDS } from "./expression.js";

// The kind an input takes: its declaration on the component. "ANY" nodes declare none.
export const inputKind = (document, components, { node, input }) => portKind(document, components, node, "inputs", input);

// The nodes the search lists for `target` ({ node, input }), as [{ id, component, outputs }]. `query`
// is what was typed after `@`: the part before a dot matches node ids (case-insensitive substring,
// prefix matches first), the part after narrows the outputs. A node is listed only with at least one
// output of the input's kind, and never to its own input.
export function searchSources(document, components, target, query = "", { kinds } = {}) {
	const kind = inputKind(document, components, target);
	if (kind === undefined && !kinds) return [];
	const fits = (outputKind) => (kinds ? kinds.includes(outputKind) : outputKind === kind);
	const dot = query.indexOf(".");
	const [name, output] = (dot < 0 ? [query, ""] : [query.slice(0, dot), query.slice(dot + 1)]).map((part) => part.toLowerCase());
	const results = [];
	for (const [id, { component }] of Object.entries(document.nodes)) {
		if (id === target.node || !id.toLowerCase().includes(name)) continue;
		const declared = components[component]?.outputs;
		const outputs = Object.entries(typeof declared === "object" ? declared : {})
			.filter(([key, { kind: outputKind }]) => fits(outputKind) && key.toLowerCase().includes(output))
			.map(([key]) => key);
		if (outputs.length) results.push({ id, component, outputs });
	}
	const prefix = (result) => result.id.toLowerCase().startsWith(name);
	return [...results.filter(prefix), ...results.filter((result) => !prefix(result))];
}

// The nodes the `#` search lists for `target`, as [{ id, component, fields }]: as searchSources, but
// matching the fields of each node's schema (hidden ones too, since they hold values) instead of its
// outputs. A node is listed only with a field of the input's kind (or of `kinds`), never to itself.
export function searchFields(document, components, target, query = "", { kinds } = {}) {
	const kind = inputKind(document, components, target);
	if (kind === undefined && !kinds) return [];
	const dot = query.indexOf(".");
	const [name, wanted] = (dot < 0 ? [query, ""] : [query.slice(0, dot), query.slice(dot + 1)]).map((part) => part.toLowerCase());
	const results = [];
	for (const [id, { component }] of Object.entries(document.nodes)) {
		if (id === target.node || !id.toLowerCase().includes(name)) continue;
		const fields = Object.entries(components[component]?.schema ?? {})
			.filter(([key, field]) => (kinds ? kinds.includes(field.kind) : field.kind === kind) && key.toLowerCase().includes(wanted))
			.map(([key]) => key);
		if (fields.length) results.push({ id, component, fields });
	}
	const prefix = (result) => result.id.toLowerCase().startsWith(name);
	return [...results.filter(prefix), ...results.filter((result) => !prefix(result))];
}

// The kinds the searches offer inside an Expression.
export const EXPRESSION_SEARCH = { kinds: EXPRESSION_KINDS };

// The Variables the search lists for `target`, as [{ name }]: named writers whose name contains
// `query` (case-insensitive, prefix matches first), listed before nodes. A Variable carries the kind
// its writer's input is fed (the output's declared kind); one with nothing feeding it yet fits any
// input. A query with a dot is a node search, so lists none.
export function searchVariables(document, components, target, query = "", { kinds } = {}) {
	const kind = inputKind(document, components, target);
	if ((kind === undefined && !kinds) || query.includes(".")) return [];
	const name = query.toLowerCase();
	const names = new Set();
	for (const [id, node] of Object.entries(document.nodes)) {
		if (components[node.component]?.relation !== "variable-writer" || !node.data?.name) continue;
		const carried = variableKind(document, components, id);
		if (carried === undefined || (kinds ? kinds.includes(carried) : carried === kind)) names.add(node.data.name);
	}
	const found = [...names].filter((variable) => variable.toLowerCase().includes(name));
	const prefix = (variable) => variable.toLowerCase().startsWith(name);
	return [...found.filter(prefix), ...found.filter((variable) => !prefix(variable))].map((variable) => ({ name: variable }));
}

// One Transaction making `from` ({ node, output } or { variable }) a Reference into `target`, replacing the edges
// feeding it: all of them, or on a collecting input just the ones in `replacing` (the row's edge;
// none for its empty row, which only adds one at the end). The Reference takes the place of the
// first edge it replaces, so a row rewired keeps its position in the order the input gathers: it
// takes that edge's `order` key, and edges without keys get them (/core/edge-order.js).
export function pickReference(document, target, from, { id, replacing }) {
	const feeding = orderedEdges(document.edges).filter(([, edge]) => edge.to.node === target.node && edge.to.input === target.input);
	const replaced = feeding.filter(([edgeId]) => !replacing || replacing.includes(edgeId)).map(([edgeId]) => edgeId);
	const order = document.edges[replaced[0]]?.order;
	const edge = { from, to: { node: target.node, input: target.input }, reference: true, ...(order !== undefined && { order }) };
	const operations = [...removeEdges(document, replaced).operations, insertEdge(document, id, edge)];
	const place = feeding.map(([edgeId]) => (edgeId === replaced[0] ? id : edgeId)).filter((edgeId) => !replaced.includes(edgeId));
	if (!place.includes(id)) place.push(id);
	operations.push(...orderEdges(applyTransaction(document, { operations }), place));
	return { name: "connect", operations };
}

// Escape leaves the typed query in the field as plain text: the text with `@query` at the caret,
// and the caret after it.
export function escapeText(text, caret, query, sigil = "@") {
	return { text: `${text.slice(0, caret)}${sigil}${query}${text.slice(caret)}`, caret: caret + 1 + query.length };
}
