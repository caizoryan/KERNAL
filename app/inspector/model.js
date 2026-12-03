// The Inspector's model (DOM-free, ported from v1 core/inspector.js): merges fields across multi-node selections,
// groups into collapsible sections, and lists ordered wire connections for collecting / non-field inputs.
import { formatReference, isExpressionSource, orderedEdges, withDefaults } from "../../engine/index.js";

function equal(a, b) {
	if (Object.is(a, b)) return true;
	if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
	if (Array.isArray(a) !== Array.isArray(b)) return false;
	const keys = Object.keys(a);
	return keys.length === Object.keys(b).length && keys.every((key) => key in b && equal(a[key], b[key]));
}

export const sourceLabel = (from) => (isExpressionSource(from) ? `=${from.expression}` : formatReference(from));

function edgesFor(document, node, input, results = {}) {
	const broken = results[node]?.broken ?? [];
	const matches = orderedEdges(document.edges).filter(([, edge]) => edge.to?.node === node && edge.to?.input === input);
	return matches.map(([id, edge]) => {
		const problem = broken.find((b) => b.edge === id);
		return {
			id,
			from: edge.from,
			source: sourceLabel(edge.from),
			...(isExpressionSource(edge.from) && { expression: edge.from.expression }),
			...(problem && { broken: problem.reason, message: problem.message }),
		};
	});
}

// inspect(document, components, selection, results) -> [{ name, kind, group, field, rows }].
// Group names are normalized lowercase so `"Transform"` and `"transform"` share one section and layout.
export function inspect(document, components, selection = [], results = {}) {
	const entries = new Map();
	for (const id of selection) {
		const node = document?.nodes?.[id];
		const base = components?.[node?.component];
		const dynamic = results?.[id]?.component?.relation === "function-call" ? results[id].component.inputs : {};
		const schema = { ...base?.schema, ...dynamic };
		if (!Object.keys(schema).length) continue;
		const data = withDefaults(base?.schema, node.data);
		const wired = results?.[id]?.wired ?? [];
		for (const [name, field] of Object.entries(schema)) {
			if (field.hidden) continue;
			const kind = field.kind ?? "any";
			const group = field.group ? String(field.group).toLowerCase() : null;
			const key = `${name}\0${kind}`;
			if (!entries.has(key)) entries.set(key, { name, kind, group, field, rows: [] });
			const matching = edgesFor(document, id, name, results);
			const exprEdge = matching.find((e) => e.expression !== undefined);
			const isWired = wired.includes(name);
			const activeEdge = exprEdge ?? matching[0];
			const value = isWired ? results[id].inputs?.[name] : (field.displayValue?.(data) ?? data[name] ?? field.default);
			const { rows } = entries.get(key);
			const source = activeEdge?.source;
			const expression = exprEdge?.expression;
			const broken = !isWired && activeEdge?.broken ? activeEdge.broken : undefined;
			const message = !isWired && activeEdge?.message ? activeEdge.message : undefined;
			const row = rows.find((other) => other.wired === isWired && other.source === source && other.expression === expression && other.broken === broken && equal(other.value, value));
			if (row) {
				row.nodes.push(id);
				for (const edge of matching) if (!row.edges.some((e) => e.id === edge.id)) row.edges.push(edge);
			} else {
				rows.push({
					value,
					nodes: [id],
					wired: isWired,
					...(source !== undefined && { source }),
					...(expression !== undefined && { expression }),
					...(matching.length && { edges: matching }),
					...(broken && { broken, message }),
				});
			}
		}
	}
	return [...entries.values()];
}

export function groups(entries) {
	const sections = new Map([[null, []]]);
	for (const entry of entries) {
		if (!sections.has(entry.group)) sections.set(entry.group, []);
		sections.get(entry.group).push(entry);
	}
	return [...sections].filter(([, list]) => list.length).map(([group, list]) => ({ group, entries: list }));
}

// Inputs without a visible schema field (e.g. `marks`) or collecting inputs with 2+ edges:
// [{ node, input, kind, collect, edges: [{ id, from, source, expression?, broken? }] }].
export function connections(document, components, selection = [], results = {}) {
	const lists = [];
	for (const node of selection) {
		const spec = results?.[node]?.component ?? components?.[document?.nodes?.[node]?.component];
		if (!spec) continue;
		const schema = spec.schema ?? {};
		const inputs = spec.inputs ?? {};
		for (const [input, decl] of Object.entries(inputs)) {
			const collect = Boolean(decl?.collect);
			const edges = edgesFor(document, node, input, results);
			const visibleField = input in schema && !schema[input]?.hidden;
			if (visibleField && !(collect && edges.length > 1)) continue;
			if (!visibleField || collect) lists.push({ node, input, kind: decl?.kind ?? "any", collect, edges });
		}
	}
	return lists;
}
