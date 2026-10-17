// Evaluation (seam 1): computes every node's outputs from a Document. DOM-free and pure:
// it never writes into the Document. Results are { [nodeId]: { outputs } | { error } }.

export function evaluate(document, components, { time = 0 } = {}) {
	const edges = Object.values(document.edges).filter(
		(edge) => edge.from.node in document.nodes && edge.to.node in document.nodes,
	);
	const results = {};

	for (const id of topologicalOrder(document.nodes, edges)) {
		const node = document.nodes[id];
		const component = components[node.component];
		if (!component) {
			results[id] = { error: `unknown component "${node.component}"` };
			continue;
		}
		const data = withDefaults(component.schema, node.data);
		const inputs = resolveInputs(id, component, data, edges, results);
		try {
			results[id] = { outputs: component.transform(inputs, data, { time }) };
		} catch (error) {
			results[id] = { error: error.message };
		}
	}
	return results;
}

export function withDefaults(schema, data = {}) {
	const filled = {};
	for (const [field, { default: fallback }] of Object.entries(schema)) filled[field] = field in data ? data[field] : fallback;
	return filled;
}

// A typed slot takes the last edge-fed value, else the node data field of the same name.
function resolveInputs(id, component, data, edges, results) {
	const inputs = {};
	for (const slot of Object.keys(component.inputs)) {
		let value = data[slot];
		for (const edge of edges) {
			if (edge.to.node !== id || edge.to.input !== slot) continue;
			const fed = results[edge.from.node]?.outputs?.[edge.from.output];
			if (fed !== undefined) value = fed;
		}
		inputs[slot] = value;
	}
	return inputs;
}

// Kahn's algorithm. Nodes on or downstream of a cycle are left out, so they get no result.
function topologicalOrder(nodes, edges) {
	const waiting = Object.fromEntries(Object.keys(nodes).map((id) => [id, 0]));
	for (const edge of edges) waiting[edge.to.node]++;
	const ready = Object.keys(waiting).filter((id) => waiting[id] === 0);
	const order = [];
	while (ready.length) {
		const id = ready.shift();
		order.push(id);
		for (const edge of edges) if (edge.from.node === id && --waiting[edge.to.node] === 0) ready.push(edge.to.node);
	}
	return order;
}
