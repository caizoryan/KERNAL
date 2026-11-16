// The Outline's model (DOM-free): the nodes that feed a Frame, in groups and in order. "Feeds" is
// what evaluation reads: upstream along the edges evaluation orders by, so through References,
// Variables (reader to writer) and the bodies of called Functions, never through a muted edge or a
// broken Reference. How it is grouped and sorted is view state (`view.outline`), never the Document.

import { evaluationEdges } from "./evaluate.js";
import { isCore } from "./component-versions.js";

export const GROUP_BY = ["component", "steps"];
export const SORT_BY = ["fields", "name", "steps"];
export const OUTLINE = { groupBy: "component", sortBy: "fields", folded: [] };

// Every node feeding `frame`, itself included, as a Map from id to its steps from the Frame: the
// fewest edges between them (a Variable hop or a Function body's tie to its call counts as one).
export function feeding(document, components, frame) {
	const steps = new Map();
	if (!(frame in (document?.nodes ?? {}))) return steps;
	const sources = new Map();
	for (const edge of evaluationEdges(document, components)) {
		if (!sources.has(edge.to.node)) sources.set(edge.to.node, []);
		sources.get(edge.to.node).push(edge.from.node);
	}
	steps.set(frame, 0);
	const queue = [frame];
	while (queue.length) {
		const id = queue.shift();
		for (const source of sources.get(id) ?? []) {
			if (steps.has(source) || !(source in document.nodes)) continue;
			steps.set(source, steps.get(id) + 1);
			queue.push(source);
		}
	}
	return steps;
}

// How many fields of a component's Schema the Inspector would show: wired or not, so a row doesn't
// move as edges are drawn.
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

// The Outline of `frame`: [{ key, label, nodes: [{ id, component, steps, fields }] }]. The one sort
// orders the rows of a group and the groups themselves, each by its first row; ties go by name.
// Empty when `frame` is no Frame of the Document.
export function outline(document, components, frame, { groupBy = OUTLINE.groupBy, sortBy = OUTLINE.sortBy } = {}) {
	if (!isCore(document?.nodes?.[frame]?.component, "frame")) return [];
	const order = ORDER[sortBy] ?? ORDER[OUTLINE.sortBy];
	const compare = (a, b) => order(a, b) || byName(a, b);
	const rows = [...feeding(document, components, frame)]
		.map(([id, steps]) => ({ id, component: document.nodes[id].component, steps, fields: tunable(components[document.nodes[id].component]) }))
		.sort(compare);
	const groups = new Map();
	for (const row of rows) {
		const { key, label } = (GROUP[groupBy] ?? GROUP[OUTLINE.groupBy])(row);
		if (!groups.has(key)) groups.set(key, { key, label, nodes: [] });
		groups.get(key).nodes.push(row);
	}
	// Rows are already sorted, so groups come out in the order of their first rows.
	return [...groups.values()];
}
