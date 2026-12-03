// Document diffs used by server-side Restore and Merge previews.

import { insert, remove, set } from "./operations.js";

const record = (value) => value && typeof value === "object" && !Array.isArray(value);

function sameArray(left, right) {
	return Array.isArray(left) && Array.isArray(right) && left.length === right.length &&
		left.every((value, i) => diffValue(value, right[i], [], []).length === 0);
}

function diffValue(before, after, path, operations) {
	if (before === after || sameArray(before, after)) return operations;
	if (record(before) && record(after)) {
		for (const key of Object.keys(before)) {
			const at = [...path, key];
			if (!Object.hasOwn(after, key)) operations.push(remove(at));
			else diffValue(before[key], after[key], at, operations);
		}
		for (const key of Object.keys(after)) {
			if (!Object.hasOwn(before, key)) operations.push(insert([...path, key], after[key]));
		}
	} else operations.push(set(path, after));
	return operations;
}

export const documentDiff = (before, after) => diffValue(before, after, [], []);

// Restore a node and its incoming edges against its current pinned manifest. Existing outgoing edges
// and every other node stay where they are. Return dropped fields for the confirmation message.
export function restoreNode(current, past, id, manifest) {
	const previous = past.nodes[id];
	if (!previous) throw new Error("the node did not exist at that position");
	if (!manifest) throw new Error("the node's component version is missing");
	const old = current.nodes[id];
	const schema = manifest.schema ?? {};
	const inputs = manifest.inputs ?? {};
	const data = Object.fromEntries(Object.entries(previous.data).filter(([field]) => Object.hasOwn(schema, field)));
	const dropped = Object.keys(previous.data).filter((field) => !Object.hasOwn(schema, field));
	const { container, ...node } = previous;
	const nodes = {
		...current.nodes,
		[id]: { ...node, component: old?.component ?? node.component, data, ...(container && current.nodes[container] && { container }) },
	};
	const edges = Object.fromEntries(Object.entries(current.edges).filter(([, edge]) => edge.to.node !== id));
	for (const [edgeId, edge] of Object.entries(past.edges)) {
		if (edge.to.node !== id || !Object.hasOwn(inputs, edge.to.input)) continue;
		if (Object.hasOwn(edges, edgeId)) continue;
		edges[edgeId] = edge;
	}
	return { operations: documentDiff(current, { ...current, nodes, edges }), dropped };
}
