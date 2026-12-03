// The Outline's model (DOM-free): the nodes that feed a Frame, in groups and in order (ported from v1 core/outline.js).
// "Feeds" traverses upstream along non-muted Wires, non-muted Expression references, and called Function subgraphs.
import { expressionReferences, isExpressionSource } from "../engine/index.js";

export const FRAME = "core/frame";
export const GROUP_BY = ["component", "steps"];
export const SORT_BY = ["fields", "name", "steps"];
export const OUTLINE = { groupBy: "component", sortBy: "fields", folded: [] };

// Every node feeding `frame`, itself included, as a Map from id to its steps from the Frame.
export function feeding(document, components, frame) {
	const steps = new Map();
	const nodes = document?.nodes ?? {};
	if (!(frame in nodes)) return steps;
	const sources = new Map();
	const outgoing = new Map();
	const push = (map, key, val) => (map.has(key) ? map.get(key).push(val) : map.set(key, [val]));
	for (const edge of Object.values(document?.edges ?? {})) {
		if (edge.muted || !(edge.to?.node in nodes)) continue;
		const refs = isExpressionSource(edge.from) ? expressionReferences(edge.from.expression).map((ref) => ref.node) : [edge.from?.node];
		for (const source of refs) {
			if (!(source in nodes)) continue;
			push(sources, edge.to.node, source);
			push(outgoing, source, edge.to.node);
		}
	}
	// Resolve apply-function -> return node inside its Function body so Function internals appear in the Outline.
	const findReturn = (callId) => {
		const name = nodes[callId]?.data?.name ?? "";
		const entry = Object.keys(nodes).find((key) => components?.[nodes[key]?.component]?.relation === "function-entry" && (nodes[key].data?.name ?? "") === name);
		if (!entry) return null;
		const explicit = nodes[entry]?.data?.return;
		if (explicit && explicit in nodes && components?.[nodes[explicit]?.component]?.relation === "function-return") return explicit;
		const seen = new Set([entry]);
		const queue = [entry];
		while (queue.length) {
			const cur = queue.shift();
			for (const next of outgoing.get(cur) ?? []) {
				if (seen.has(next)) continue;
				seen.add(next);
				if (components?.[nodes[next]?.component]?.relation === "function-return") return next;
				queue.push(next);
			}
		}
		return null;
	};
	steps.set(frame, 0);
	const queue = [frame];
	while (queue.length) {
		const id = queue.shift();
		const upstream = [...(sources.get(id) ?? [])];
		if (components?.[nodes[id]?.component]?.relation === "function-call") {
			const ret = findReturn(id);
			if (ret) upstream.push(ret);
		}
		for (const source of upstream) {
			if (steps.has(source) || !(source in nodes)) continue;
			steps.set(source, steps.get(id) + 1);
			queue.push(source);
		}
	}
	return steps;
}

const tunable = (component) => Object.values(component?.schema ?? {}).filter((field) => !field.hidden).length;

const ORDER = {
	fields: (a, b) => b.fields - a.fields,
	name: () => 0,
	steps: (a, b) => a.steps - b.steps,
};
const byName = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const GROUP = {
	component: (row) => ({ key: row.component, label: row.component }),
	steps: (row) => ({ key: String(row.steps), label: row.steps === 0 ? "the Frame" : row.steps === 1 ? "1 step away" : `${row.steps} steps away` }),
};

// The Outline of `frame`: [{ key, label, nodes: [{ id, component, steps, fields }] }].
// Empty when `frame` is not a Frame of the Document.
export function outline(document, components, frame, { groupBy = OUTLINE.groupBy, sortBy = OUTLINE.sortBy } = {}) {
	if (document?.nodes?.[frame]?.component !== FRAME) return [];
	const order = ORDER[sortBy] ?? ORDER[OUTLINE.sortBy];
	const compare = (a, b) => order(a, b) || byName(a, b);
	const rows = [...feeding(document, components, frame)]
		.map(([id, steps]) => ({ id, component: document.nodes[id].component, steps, fields: tunable(components?.[document.nodes[id].component]) }))
		.sort(compare);
	const groups = new Map();
	for (const row of rows) {
		const { key, label } = (GROUP[groupBy] ?? GROUP[OUTLINE.groupBy])(row);
		if (!groups.has(key)) groups.set(key, { key, label, nodes: [] });
		groups.get(key).nodes.push(row);
	}
	return [...groups.values()];
}
