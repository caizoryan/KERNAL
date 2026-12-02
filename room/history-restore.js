import { diff } from "./diff.js";
import { isNamedVersionKey } from "./named-versions.js";

export class HistoryNodeMissing extends Error {}
export class HistorySchemaMissing extends Error {}
// The viewer read a Schema for a component version the Document no longer holds.
export class HistorySchemaStale extends Error {}

export async function planHistoryRestore(current, past, { node, componentShape }) {
	if (node === undefined) return { operations: diff(current, past).filter(({ path }) => !isNamedVersionKey(path[0])), dropped: [] };
	if (!Object.hasOwn(past.nodes ?? {}, node)) throw new HistoryNodeMissing(`no node ${node} at that Log position`);

	const historical = past.nodes[node];
	const shape = await componentShape(current, historical.component);
	if (!shape?.fields && Object.keys(historical.data ?? {}).length) {
		throw new HistorySchemaMissing(`cannot read the current Schema of ${historical.component}`);
	}
	const dropped = new Set();
	const restored = shape?.component ? { ...historical, component: shape.component } : { ...historical };
	if (historical.data && shape?.fields) {
		restored.data = Object.fromEntries(Object.entries(historical.data).filter(([field]) => {
			if (shape.fields.has(field)) return true;
			dropped.add(field);
			return false;
		}));
	}
	const edges = new Map(Object.entries(current.edges ?? {}).filter(([, edge]) => edge.to?.node !== node));
	for (const [id, edge] of Object.entries(past.edges ?? {})) {
		if (edge.to?.node !== node) continue;
		const input = edge.to.input;
		if (input !== undefined && shape?.inputs instanceof Set && !shape.inputs.has(input)) {
			dropped.add(input);
			continue;
		}
		// An edge with the historical id may now point at a different node. Leave it alone.
		edges.set(edges.has(id) ? crypto.randomUUID() : id, edge);
	}
	const after = { ...current, nodes: { ...current.nodes, [node]: restored } };
	if (current.edges || edges.size) after.edges = Object.fromEntries(edges);
	return { operations: diff(current, after), dropped: [...dropped].sort() };
}
