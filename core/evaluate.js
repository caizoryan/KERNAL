// Evaluation (seam 1): computes every node's outputs from a Document. DOM-free and pure:
// it never writes into the Document. Results are { [nodeId]: { outputs } | { error } }.
// One broken node never breaks the graph: a cycle, a throwing transform, or a missing component
// (or one whose file failed to load, reported through `failures`) errors only its own nodes,
// and nodes fed by an errored node see no value from it.

export function evaluate(document, components, { time = 0, failures = {} } = {}) {
	return run(document, components, { time, failures }, null, {});
}

// Incremental evaluation for a live client. Each update marks the nodes it changed (component,
// node data or incoming edges; never position) and everything downstream of them as dirty;
// each time change (from the Clock) marks the nodes that declare `time` and their downstream.
// Changes coalesce into one tick, scheduled through `schedule`, which re-evaluates only the
// dirty nodes, in topological order, and hands the new results to `onResults`. A time change
// when no node declares `time` schedules nothing.
export function createEvaluator(components, { failures = {}, schedule = queueMicrotask, onResults = () => {} } = {}) {
	let evaluated = null; // the Document the current results were computed from
	let latest = null;
	let results = {};
	let time = 0;
	let timeChanged = false;
	let pending = false;

	function tick() {
		pending = false;
		let dirty = null;
		if (evaluated) {
			const changed = changedNodes(evaluated, latest);
			if (timeChanged) for (const id of timedNodes(latest, components)) changed.add(id);
			dirty = downstream(changed, liveEdges(latest));
		}
		results = run(latest, components, { time, failures }, dirty, results);
		evaluated = latest;
		timeChanged = false;
		onResults(results);
	}

	const request = () => pending || ((pending = true), schedule(tick));

	return {
		update(document) {
			latest = document;
			request();
		},
		setTime(next) {
			if (next === time) return;
			time = next;
			if (!latest || timedNodes(latest, components).length === 0) return;
			timeChanged = true;
			request();
		},
		results: () => results,
	};
}

function timedNodes(document, components) {
	return Object.keys(document.nodes).filter((id) => components[document.nodes[id].component]?.time);
}

function changedNodes(before, after) {
	const changed = new Set();
	for (const [id, node] of Object.entries(after.nodes)) {
		const old = before.nodes[id];
		if (old === node) continue;
		if (!old || old.component !== node.component || JSON.stringify(old.data) !== JSON.stringify(node.data)) changed.add(id);
	}
	const edgesBefore = Object.fromEntries(Object.entries(before.edges).filter(([, e]) => isLive(e, before)));
	const edgesAfter = Object.fromEntries(Object.entries(after.edges).filter(([, e]) => isLive(e, after)));
	for (const id of new Set([...Object.keys(edgesBefore), ...Object.keys(edgesAfter)])) {
		const [old, now] = [edgesBefore[id], edgesAfter[id]];
		if (JSON.stringify(old) === JSON.stringify(now)) continue;
		for (const edge of [old, now]) if (edge && edge.to.node in after.nodes) changed.add(edge.to.node);
	}
	return changed;
}

function downstream(ids, edges) {
	const reached = new Set(ids);
	const stack = [...ids];
	while (stack.length) {
		const id = stack.pop();
		for (const edge of edges) if (edge.from.node === id && !reached.has(edge.to.node)) reached.add(edge.to.node), stack.push(edge.to.node);
	}
	return reached;
}

// Evaluates the nodes in `dirty` (all nodes when null) in topological order, keeping every other
// node's previous result. `dirty` must already include everything downstream of a change.
function run(document, components, options, dirty, previous) {
	const edges = liveEdges(document);
	const { order, cyclic } = topologicalOrder(Object.keys(document.nodes), edges);
	const results = {};
	for (const id of cyclic) results[id] = { error: "part of a cycle" };
	for (const id of order) {
		if (dirty && !dirty.has(id) && id in previous) results[id] = previous[id];
		else results[id] = evaluateNode(id, document.nodes[id], components, edges, results, options);
	}
	return results;
}

function evaluateNode(id, node, components, edges, results, { time, failures }) {
	const component = components[node.component];
	if (!component) return { error: failures[node.component] ?? `unknown component "${node.component}"` };
	try {
		const data = withDefaults(component.schema, node.data);
		const inputs = resolveInputs(id, component, data, edges, results);
		// Only a component that declares `time` sees it, so every other transform is pure in its
		// inputs and data alone and need not re-run as the Clock advances.
		return { outputs: component.transform(inputs, data, component.time ? { time } : {}) };
	} catch (error) {
		return { error: error?.message ?? String(error) };
	}
}

function liveEdges(document) {
	return Object.values(document.edges).filter((edge) => isLive(edge, document));
}

function isLive(edge, document) {
	return edge.from.node in document.nodes && edge.to.node in document.nodes;
}

// Node data with every missing schema field filled from its default. Fields outside the schema
// are kept: "ANY" and "COLLECTS" nodes hold arbitrary keys.
export function withDefaults(schema, data = {}) {
	const filled = { ...data };
	for (const [field, { default: fallback }] of Object.entries(schema)) if (!(field in data)) filled[field] = fallback;
	return filled;
}

// Every edge into a node delivers a packet of { key: value }, in edge order (the order of the
// Document's edges). An edge naming its ports delivers { [to.input]: value }; an edge naming
// no ports delivers the upstream node's whole outputs, keyed as they are (the old node-to-node
// wiring). Upstream nodes with no result (errored) deliver nothing.
function packets(id, edges, results) {
	const delivered = [];
	for (const edge of edges) {
		if (edge.to.node !== id) continue;
		const outputs = results[edge.from.node]?.outputs;
		if (outputs === undefined) continue;
		const value = edge.from.output === undefined ? outputs : outputs[edge.from.output];
		const key = edge.to.input ?? edge.from.output;
		if (key === undefined) delivered.push(value && typeof value === "object" ? value : {});
		else delivered.push({ [key]: value });
	}
	return delivered;
}

// The old input semantics. A typed slot takes the last delivered value, else node data (which
// holds the schema default). A collect slot gathers every delivered value in edge order. "ANY"
// merges every delivered key over node data. "COLLECTS" gathers every delivered key into a list.
function resolveInputs(id, component, data, edges, results) {
	const delivered = packets(id, edges, results);
	const each = (visit) => {
		for (const packet of delivered) for (const [key, value] of Object.entries(packet)) if (value !== undefined) visit(key, value);
	};

	if (component.inputs === "ANY") {
		const inputs = { ...data };
		each((key, value) => (inputs[key] = value));
		return inputs;
	}
	if (component.inputs === "COLLECTS") {
		const inputs = { ...data };
		const grouped = {};
		each((key, value) => (grouped[key] ??= []).push(value));
		return Object.assign(inputs, grouped);
	}
	const inputs = {};
	for (const [slot, declaration] of Object.entries(component.inputs)) inputs[slot] = declaration.collect ? [] : data[slot];
	each((key, value) => {
		const declaration = component.inputs[key];
		if (!declaration) return;
		if (declaration.collect) inputs[key].push(value);
		else inputs[key] = value;
	});
	return inputs;
}

// Orders nodes so each comes after everything feeding it. Nodes on a cycle are set apart as
// `cyclic`; the rest, including nodes downstream of a cycle, are ordered without them.
function topologicalOrder(ids, edges) {
	const order = kahn(ids, edges);
	if (order.length === ids.length) return { order, cyclic: new Set() };
	const placed = new Set(order);
	const cyclic = new Set(ids.filter((id) => !placed.has(id) && reachesItself(id, edges)));
	const rest = ids.filter((id) => !cyclic.has(id));
	return { order: kahn(rest, edges.filter((e) => !cyclic.has(e.from.node) && !cyclic.has(e.to.node))), cyclic };
}

function kahn(ids, edges) {
	const waiting = Object.fromEntries(ids.map((id) => [id, 0]));
	for (const edge of edges) waiting[edge.to.node]++;
	const ready = ids.filter((id) => waiting[id] === 0);
	const order = [];
	while (ready.length) {
		const id = ready.shift();
		order.push(id);
		for (const edge of edges) if (edge.from.node === id && --waiting[edge.to.node] === 0) ready.push(edge.to.node);
	}
	return order;
}

function reachesItself(start, edges) {
	const seen = new Set();
	const stack = [start];
	while (stack.length) {
		const id = stack.pop();
		for (const edge of edges) {
			if (edge.from.node !== id) continue;
			if (edge.to.node === start) return true;
			if (!seen.has(edge.to.node)) seen.add(edge.to.node), stack.push(edge.to.node);
		}
	}
	return false;
}
