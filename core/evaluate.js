import { edgeEligible } from "./edge-rule.js";
import { isCore } from "./component-versions.js";
import { orderedEdges } from "./edge-order.js";
import { handlesMuted, valueHandle } from "./handle-edits.js";
import { evaluateExpression, expressionReferences, fitExpressionValue, isExpressionSource, parseCached } from "./expression.js";
// Evaluation (seam 1): computes every node's outputs from a Document. DOM-free and pure:
// it never writes into the Document. Results are { [nodeId]: { outputs, inputs, wired } | { error } }:
// `inputs` is what the Transform received and `wired` lists the input slots fed by an edge or variable.
// One broken node never breaks the graph: a cycle, a throwing transform, or a missing component
// (or one whose file failed to load, reported through `failures`) errors only its own nodes,
// and nodes fed by an errored node see no value from it.

export function evaluate(document, components, { time = 0, failures = {} } = {}) {
	return run(document, components, { time, failures, calls: [], resources: createResources() }, null, {});
}

// Node-owned resources (ADR 0009). A Transform is pure, but a node that makes pixels needs
// something that outlives one evaluation (a canvas, a GL context). A Transform asks its context
// for `resource(name, create, dispose)` and gets the same value on every evaluation of that
// node, created on first use. The store belongs to the evaluator, which disposes a node's
// resources when the node leaves the Document or changes component, and all of them when it is
// discarded. `evaluate()` has an ephemeral store that is simply dropped.
function createResources() {
	const owners = new Map(); // node id -> { component, resources: Map<name, { value, dispose }> }
	const disposeOwner = (id) => {
		for (const { value, dispose } of owners.get(id)?.resources.values() ?? []) {
			try {
				dispose?.(value);
			} catch {
				// A resource failing to clean up must not stop the others.
			}
		}
		owners.delete(id);
	};
	return {
		// The `resource` function for the transform of node `id` (a component `component`). Nodes
		// inside a Function call belong to the calling node (`owner`) and are told apart by name.
		forNode(id, { owner = id, ownerComponent }) {
			const prefix = owner === id ? "" : `${id}/`;
			return (name, create, dispose) => {
				if (owners.get(owner)?.component !== ownerComponent) disposeOwner(owner);
				if (!owners.has(owner)) owners.set(owner, { component: ownerComponent, resources: new Map() });
				const { resources } = owners.get(owner);
				if (!resources.has(prefix + name)) resources.set(prefix + name, { value: create(), dispose });
				return resources.get(prefix + name).value;
			};
		},
		// Disposes the resources of nodes that are gone from `document` or no longer use their component.
		sweep(document) {
			for (const [id, { component }] of [...owners]) if (document.nodes[id]?.component !== component) disposeOwner(id);
		},
		disposeAll() {
			for (const id of [...owners.keys()]) disposeOwner(id);
		},
	};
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
	const stale = new Set(); // nodes that asked to be evaluated again (`invalidate`)
	const resources = createResources();
	const invalidate = (id) => {
		stale.add(id);
		request();
	};

	function tick() {
		pending = false;
		resources.sweep(latest);
		let dirty = null;
		if (evaluated) {
			const changed = changedNodes(evaluated, latest, components);
			if (timeChanged) for (const id of timedNodes(latest, components)) changed.add(id);
			for (const id of stale) changed.add(id);
			// Nothing to evaluate (a node moved, an equal Document): the results stand as they are
			// and nobody downstream is told.
			if (changed.size === 0) {
				stale.clear();
				evaluated = latest;
				timeChanged = false;
				return;
			}
			dirty = downstream(changed, [...evaluationEdges(evaluated, components), ...evaluationEdges(latest, components)]);
		}
		stale.clear();
		results = run(latest, components, { time, failures, calls: [], resources, invalidate }, dirty, results);
		evaluated = latest;
		timeChanged = false;
		onResults(results);
	}

	const request = () => pending || ((pending = true), schedule(tick));

	return {
		reload(next, nextFailures = {}) {
			components = next;
			failures = nextFailures;
			resources.disposeAll();
			evaluated = null;
			if (latest) request();
		},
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
		// Releases every node's resources; the evaluator is not used afterwards.
		dispose: () => resources.disposeAll(),
	};
}

function timedNodes(document, components) {
	return Object.keys(document.nodes).filter((id) => components[document.nodes[id].component]?.time);
}

function changedNodes(before, after, components) {
	const changed = new Set(Object.keys(before.nodes).filter((id) => !(id in after.nodes)));
	if (before.functions !== after.functions && JSON.stringify(before.functions) !== JSON.stringify(after.functions)) {
		for (const [id, node] of Object.entries(after.nodes)) if (isCore(node.component, "apply-function")) changed.add(id);
	}
	for (const [id, node] of Object.entries(after.nodes)) {
		const old = before.nodes[id];
		if (old === node) continue;
		if (!old || old.component !== node.component || old.passThrough !== node.passThrough || JSON.stringify(old.data) !== JSON.stringify(node.data)) changed.add(id);
	}
	// The same edges object means the same edges: only whether each is live can differ, and with
	// nothing else changed it can't, so there is nothing to compare.
	if (before.edges === after.edges) {
		if (changed.size === 0) return changed;
		// Liveness and the reason a Reference is broken depend on the nodes at its ends.
		for (const [, edge] of Object.entries(after.edges)) {
			if (edge.to.node in after.nodes && standing(edge, before, components) !== standing(edge, after, components)) changed.add(edge.to.node);
		}
		return changed;
	}
	const edgesBefore = Object.fromEntries(Object.entries(before.edges).filter(([, e]) => isLive(e, before, components)));
	const edgesAfter = Object.fromEntries(Object.entries(after.edges).filter(([, e]) => isLive(e, after, components)));
	for (const id of new Set([...Object.keys(edgesBefore), ...Object.keys(edgesAfter)])) {
		const [old, now] = [edgesBefore[id], edgesAfter[id]];
		if (JSON.stringify(old) === JSON.stringify(now)) continue;
		for (const edge of [old, now]) if (edge && edge.to.node in after.nodes) changed.add(edge.to.node);
	}
	// A Reference that stays dead can change its reason (missing to kind), which its node reports.
	for (const [id, edge] of Object.entries(after.edges)) {
		const old = before.edges[id];
		if (edge.reference && old?.reference && edge.to.node in after.nodes && standing(old, before, components) !== standing(edge, after, components)) changed.add(edge.to.node);
	}
	// Edge order is part of what a node receives: the same edges in a new order change it too.
	const incoming = (edges) => {
		const into = {};
		for (const [id, edge] of orderedEdges(edges)) (into[edge.to.node] ??= []).push(id);
		return into;
	};
	const [orderBefore, orderAfter] = [incoming(edgesBefore), incoming(edgesAfter)];
	for (const id of Object.keys(orderAfter)) if (id in after.nodes && orderBefore[id]?.join() !== orderAfter[id].join()) changed.add(id);
	return changed;
}

// Whether an edge counts, and for a Reference that doesn't, why.
function standing(edge, document, components) {
	if (!edgeEligible(edge, document.nodes, null)) return "off";
	return (edge.reference && brokenReason(edge, document, components)) || "live";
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
	const edges = evaluationEdges(document, components);
	const { order, cyclic } = topologicalOrder(Object.keys(document.nodes), edges);
	const results = { ...options.seeds };
	options = { ...options, rootDocument: options.rootDocument ?? document, rootResults: options.rootResults ?? results };
	for (const id of cyclic) results[id] = { error: "part of a cycle" };
	for (const id of order) {
		if (options.seeds && id in options.seeds) continue;
		if (dirty && !dirty.has(id) && id in previous) results[id] = previous[id];
		else results[id] = evaluateNode(id, document.nodes[id], components, edges, results, { ...options, document });
	}
	// The References that don't count, reported on the node whose input they feed. A node kept from
	// `previous` already carries its own: a Reference going live or broken makes its node dirty.
	const brokenByNode = {};
	for (const [edgeId, reason] of brokenReferences(document, components)) {
		const edge = document.edges[edgeId];
		(brokenByNode[edge.to.node] ??= []).push({ edge: edgeId, input: edge.to.input, reason });
	}
	for (const [id, broken] of Object.entries(brokenByNode)) {
		const carriedOver = dirty && !dirty.has(id) && id in previous;
		if (!carriedOver && !(options.seeds && id in options.seeds)) results[id] = { ...results[id], broken: [...(results[id]?.broken ?? []), ...broken] };
	}
	return results;
}

function evaluateNode(id, node, components, edges, results, options) {
	const evaluated = evaluateOutputs(id, node, components, edges, results, options);
	const failing = expressionFailures(id, components[node.component], edges, results);
	const result = failing.length ? { ...evaluated, broken: failing } : evaluated;
	const handles = forwardedHandles(id, node, components[node.component], edges, results, result);
	if (result.callHandles) delete result.callHandles;
	return handles ? { ...result, handles } : result;
}

function evaluateOutputs(id, node, components, edges, results, options) {
	const { time, failures, document } = options;
	const component = components[node.component];
	if (!component) return { error: failures[node.component] ?? `unknown component "${node.component}"` };
	try {
		const data = withDefaults(component.schema, node.data);
		const delivered = packets(id, edges, results, component);
		const { inputs, wired, editableInputs } = resolveInputs(component, data, delivered);
		if (node.passThrough) return { outputs: passThrough(id, component, inputs, edges), inputs, wired };
		if (component.relation === "variable-reader") {
			const writer = edges.find((edge) => edge.variable && edge.to.node === id);
			return { outputs: writer ? results[writer.from.node]?.outputs ?? {} : {}, inputs, wired: [] };
		}
		if (component.relation === "function-entry") return { outputs: {}, inputs, wired: [] };
		if (component.relation === "function-call") {
			const call = callFunction(data.name, inputs, document, components, results, { ...options, owner: options.owner ?? id, ownerComponent: options.ownerComponent ?? node.component });
			return { outputs: call.outputs, inputs, wired, ...(call.handles && { callHandles: call.handles }) };
		}
		// Only a component that declares `time` sees it, so every other transform is pure in its
		// inputs and data alone and need not re-run as the Clock advances.
		return {
			...ownHandleApart(component, component.transform(inputs, data, {
				id,
				// The input slots fed by an edge, Reference or Expression (a transform may ignore data that wiring replaces).
				wired,
				resource: options.resources.forNode(id, { owner: options.owner, ownerComponent: options.ownerComponent ?? node.component }),
				// Asks for this node (or the function call it runs inside) to be evaluated again.
				invalidate: () => options.invalidate?.(options.owner ?? id),
				...(component.time && { time }),
				...(component.packetInputs && { packets: delivered.map(({ packet }) => packet) }),
			})),
			inputs,
			wired,
			...(Object.keys(editableInputs).length && { editableInputs }),
		};
	} catch (error) {
		// A transform may attach the `outputs` it last produced to the error it throws (a shader whose
		// source no longer compiles keeps showing its last image): the node still shows its error, but
		// downstream nodes keep receiving those outputs rather than "no value".
		return { error: error?.message ?? String(error), ...(error?.outputs && ownHandleApart(component, error.outputs)) };
	}
}

// ---- Handles travel with marks (ADR 0028). A component's own Handle is the `handle` its
// Transform returns; it is kept on the result as `ownHandle`, out of the outputs, so it is never a
// port. A component that still declares a `handle` output (a version from before ADR 0028) keeps it
// there, wired by Handle edges as it was.
const declaresHandlePort = (component) => typeof component?.outputs === "object" && component.outputs.handle !== undefined;

function ownHandleApart(component, outputs) {
	if (!outputs || typeof outputs !== "object") return { outputs };
	// Dynamic outputs can themselves be named `handle` (a Keyframes track).
	const key = valueHandle in outputs ? valueHandle : "handle";
	if (!(key in outputs) || (key === "handle" && declaresHandlePort(component))) return { outputs };
	// Copied with its descriptors, so an output kept off the ports (unenumerable) stays so.
	const rest = Object.defineProperties({}, Object.getOwnPropertyDescriptors(outputs));
	delete rest[key];
	return { outputs: rest, ...(outputs[key] && { ownHandle: outputs[key] }) };
}

// The Handles a node passes on, as { [output]: [{ node, handle }] }, or undefined for none. They
// arrive along the edges into it from an output that carries Handles (a node's `marks`, a Variable's
// `value`), unless the edge has Muted Handles or its input opts out (`handles: false`), in edge
// order. The component's `handles` says how they leave on its `handlesOutput` (default `marks`):
//   "pass"  (the default) where they stand, moved by `handleMatrix(inputs)` when it has one, with
//           its own Handle on top;
//   "level" inside its own Handle, as its `children` (a group, a Frame);
//   "none"  not at all: only its own Handle leaves.
// A node passing through passes them on as they are. A function call passes on the Handles that
// reach its return node, each output's from the return input of the same name (see `callFunction`).
// A component that declares a `handle` port forwards only its own Handle, as Handle edges did.
function forwardedHandles(id, node, component, edges, results, result) {
	if (component?.relation === "function-call") return result.callHandles;
	if (!component || component.relation === "function-entry") return undefined;
	if (declaresHandlePort(component)) return result.outputs?.handle ? { marks: [{ node: id, handle: result.outputs.handle }] } : undefined;
	if (component.relation === "variable-reader") {
		const writer = edges.find((edge) => edge.variable && edge.to.node === id);
		return writer ? results[writer.from.node]?.handles : undefined;
	}
	// Each wire into `marks` is counted as the Transform sees it, in its collected list: one per edge
	// that delivers a value, muted Handles or not, so `wires[i]` is the Handles of `inputs.marks[i]`.
	const incoming = [];
	const wires = [];
	const others = [];
	for (const edge of edges) {
		if (edge.to.node !== id || edge.dependency || edge.variable) continue;
		const delivers = edge.from.output !== undefined && results[edge.from.node]?.outputs?.[edge.from.output] !== undefined;
		const wire = edge.to.input === "marks" && delivers ? wires.push([]) - 1 : -1;
		if (handlesMuted(edge, true)) continue;
		if (typeof component.inputs === "object" && component.inputs[edge.to.input]?.handles === false) continue;
		const arriving = results[edge.from.node]?.handles?.[edge.from.output];
		if (!arriving) continue;
		incoming.push(...arriving);
		(wire >= 0 ? wires[wire] : others).push(...arriving);
	}
	const handle = result.ownHandle;
	const visual = handle && (handle.mount || !handle.editOutput);
	const own = visual ? [{ node: id, handle }] : [];
	const mode = node.passThrough ? "pass" : component.handles ?? "pass";
	let forwarded;
	if (mode === "none") forwarded = own;
	// A level that errored has no Handle to place its children in, so they wait until it is fixed.
	else if (mode === "level") forwarded = own.length ? [{ node: id, handle: { ...result.ownHandle, children: levelChildren(id, result.ownHandle, incoming, wires, others) } }] : [];
	else {
		const matrix = !node.passThrough && incoming.length && component.handleMatrix?.(result.inputs ?? {});
		forwarded = [...(matrix ? [{ node: id, handle: { passThrough: true, children: incoming, matrix } }] : incoming), ...own];
	}
	return forwarded.length ? { [component.handlesOutput ?? "marks"]: forwarded } : undefined;
}

// A level's children. One that draws each wire into `marks` somewhere of its own (a column, a
// kaleidoscope's copy) gives its Handle `wireMatrices`: for each wire, the matrix from that wire's
// points to the level's own, or null when its Handles stay behind. Each wire's Handles then pass
// through that matrix, and the Handles of its other inputs stand as they are.
function levelChildren(id, own, incoming, wires, others) {
	if (!Array.isArray(own.wireMatrices)) return incoming;
	const placed = wires.flatMap((list, i) => (own.wireMatrices[i] && list.length ? [{ node: id, handle: { passThrough: true, children: list, matrix: own.wireMatrices[i] } }] : []));
	return [...others, ...placed];
}

// A node passing through skips its transform: each output carries the input of the same name, else
// the first wired input of the same kind, else nothing. A collecting input of marks passes on all its
// marks; any other collecting input passes on its first value, so a number stays one number.
function passThrough(id, component, inputs, edges) {
	if (typeof component.outputs !== "object" || typeof component.inputs !== "object") return {};
	const wiredInputs = new Set(edges.filter((edge) => edge.to.node === id).map((edge) => edge.to.input));
	const value = (name) => {
		const { collect, kind } = component.inputs[name];
		if (!collect) return inputs[name];
		const all = [inputs[name] ?? []].flat(kind === "marks" ? Infinity : 1);
		return kind === "marks" ? all : all[0];
	};
	return Object.fromEntries(
		Object.entries(component.outputs).map(([name, { kind }]) => {
			const source = name in component.inputs && component.inputs[name].kind === kind ? name : Object.keys(component.inputs).find((input) => wiredInputs.has(input) && component.inputs[input].kind === kind);
			return [name, source === undefined ? undefined : value(source)];
		})
	);
}

// Wireless relations take part in ordering, cycle detection and incremental dirtiness. A Reference
// from a Variable becomes an edge from its writer's `value`, as a reader's is. Exported for the
// Outline (/core/outline.js), which lists what feeds a Frame by walking these same edges.
export function evaluationEdges(document, components) {
	const writers = variableWriters(document, components);
	const edges = liveEntries(document, components).flatMap(([edgeId, edge]) => {
		if (isExpressionSource(edge.from)) return expressionEdges(edgeId, edge, document, components, writers);
		if (edge.from.field !== undefined) return [{ ...edge, from: { ...edge.from, stored: storedValue(document, components, edge.from) } }];
		if (!isVariableSource(edge.from)) return [edge];
		const writer = writers.get(edge.from.variable);
		return writer === undefined ? [] : [{ ...edge, from: { node: writer, output: "value" } }];
	});
	for (const [id, node] of Object.entries(document.nodes)) {
		if (components[node.component]?.relation !== "variable-reader") continue;
		const writer = writers.get(node.data?.name ?? "");
		if (writer) edges.push({ from: { node: writer }, to: { node: id }, variable: true });
	}
	const definitions = functionDefinitions(document, components);
	for (const [id, node] of Object.entries(document.nodes)) {
		if (components[node.component]?.relation !== "function-call") continue;
		const definition = definitions[node.data?.name];
		if (!definition || !Array.isArray(definition.nodes) || definition.nodes.includes(id)) continue;
		for (const source of [definition.entry, ...definition.nodes]) {
			if (source in document.nodes) edges.push({ from: { node: source }, to: { node: id }, dependency: true });
		}
	}
	return edges;
}

// Stored functions reference nodes, never closures. Discovering the live downstream graph also
// makes edits to a definition immediately available without a separate compile action.
function functionDefinitions(document, components) {
	const definitions = { ...document.functions };
	const live = liveEdges(document, components);
	for (const [entry, node] of Object.entries(document.nodes)) {
		if (components[node.component]?.relation !== "function-entry") continue;
		const nodes = [];
		let returned = null;
		const visit = (id) => {
			for (const edge of live) {
				const next = edge.to.node;
				if (edge.from.node !== id || next === entry || nodes.includes(next)) continue;
				nodes.push(next);
				if (components[document.nodes[next].component]?.relation === "function-return") returned ??= next;
				else visit(next);
			}
		};
		visit(entry);
		for (const [name, definition] of Object.entries(definitions)) if (definition?.entry === entry) delete definitions[name];
		definitions[node.data?.name ?? ""] = { entry, args: argsOf(node), nodes, return: returned };
	}
	return definitions;
}

function callFunction(name, inputs, document, components, outerResults, options) {
	document = options.rootDocument;
	const definition = functionDefinitions(document, components)[name];
	if (!definition || !Array.isArray(definition.nodes) || !(definition.entry in document.nodes)) {
		throw new Error(`invalid or unknown function "${name}"`);
	}
	if (options.calls.includes(name)) throw new Error(`function cycle: ${[...options.calls, name].join(" → ")}`);
	const ids = new Set([definition.entry, ...definition.nodes]);
	if (!definition.return || !ids.has(definition.return)) throw new Error(`function "${name}" has no return`);
	const nodes = Object.fromEntries([...ids].filter((id) => id in document.nodes).map((id) => [id, document.nodes[id]]));
	const edges = Object.fromEntries(Object.entries(document.edges).filter(([, edge]) => ids.has(edge.to.node)));
	// Only declared arguments reach the body, each under its own name.
	const args = argsOf(document.nodes[definition.entry]);
	const seeds = { [definition.entry]: { outputs: Object.fromEntries(args.map((arg) => [arg, inputs[arg]])) } };
	// Inputs wired into a function body from outside are read from this evaluation, while
	// every body node is evaluated afresh with the call's own entry packet.
	for (const edge of evaluationEdges(document, components)) {
		if (!ids.has(edge.to.node) || edge.from.node === undefined || ids.has(edge.from.node)) continue;
		const source = edge.from.node;
		nodes[source] = document.nodes[source];
		seeds[source] = outerResults[source] ?? options.rootResults[source] ?? { outputs: {} };
	}
	const nested = { ...document, nodes, edges };
	const results = run(nested, components, { ...options, calls: [...options.calls, name], seeds }, null, {});
	const returned = results[definition.return];
	const cycle = Object.values(results).find((result) => result.error?.includes("cycle"));
	if (cycle) throw new Error(cycle.error);
	if (returned?.error) throw new Error(returned.error);
	return { outputs: returned?.outputs ?? {}, handles: callHandles(definition.return, nested, components, results, options.owner) };
}

// The Handles leaving a call (ADR 0034): for each input of the return node, the Handles arriving
// along its live edges (Muted Handles and all, as `forwardedHandles` reads them), leaving on the
// call's output of that name. Each output's list is wrapped in a pass-through Handle carrying this
// call's `results`, so a Frame reads a body node's inputs as this call evaluated them rather than
// as the body evaluates on its own. Undefined when none arrive.
function callHandles(returnId, document, components, results, call) {
	const out = {};
	for (const edge of evaluationEdges(document, components)) {
		if (edge.to.node !== returnId || edge.dependency || edge.variable || edge.from.output === undefined) continue;
		if (handlesMuted(edge, true)) continue;
		const arriving = results[edge.from.node]?.handles?.[edge.from.output];
		if (arriving?.length) (out[edge.to.input] ??= []).push(...arriving);
	}
	const entries = Object.entries(out);
	if (!entries.length) return undefined;
	return Object.fromEntries(entries.map(([output, children]) => [output, [{ node: call, handle: { passThrough: true, children, results } }]]));
}

const argsOf = (node) => (Array.isArray(node?.data?.args) ? node.data.args.filter((arg) => typeof arg === "string" && arg) : []);

// The ports a node's own data declares, for the nodes whose ports aren't fixed by their component:
// a create-function outputs its arguments, and a call takes as inputs the arguments of the
// create-function of the same name. Null for every other node.
export function functionPorts(document, components, id) {
	const node = document.nodes[id];
	const relation = components[node?.component]?.relation;
	if (relation === "function-entry") return { inputs: [], outputs: argsOf(node) };
	if (relation !== "function-call") return null;
	const entry = Object.values(document.nodes).find(
		(other) => components[other.component]?.relation === "function-entry" && (other.data?.name ?? "") === (node.data?.name ?? "")
	);
	return { inputs: argsOf(entry), outputs: [] };
}

function liveEdges(document, components) {
	return liveEntries(document, components).map(([, edge]) => edge);
}

function liveEntries(document, components) {
	const nodes = new Set(Object.keys(document.nodes));
	return orderedEdges(document.edges).filter(([, edge]) => edgeEligible(edge, nodes, edge.reference && brokenReason(edge, document, components)));
}

// ---- Expressions (ADR 0029) and Field References. An Expression's edge has no source node: it
// carries its parsed text and where each of its References reads from (a Variable's writer, a node's
// output or field), and one dependency edge per source node puts it after them. A Field Reference
// (`#node.field`) reads what the node received for that field, else what its data holds.
const referenceKey = (ref) => JSON.stringify([ref.node, ref.output, ref.field, ref.variable]);

function expressionEdges(edgeId, edge, document, components, writers) {
	const { tree } = parseCached(edge.from.expression);
	const sources = new Map();
	for (const ref of expressionReferences(edge.from.expression)) {
		if (isVariableSource(ref)) sources.set(referenceKey(ref), { node: writers.get(ref.variable), output: "value" });
		else if (ref.field !== undefined) sources.set(referenceKey(ref), { ...ref, stored: storedValue(document, components, ref) });
		else sources.set(referenceKey(ref), ref);
	}
	const nodes = new Set([...sources.values()].map((source) => source.node));
	return [
		{ ...edge, edgeId, from: { expression: edge.from.expression, tree, sources } },
		...[...nodes].map((node) => ({ from: { node }, to: { node: edge.to.node }, dependency: true })),
	];
}

const storedValue = (document, components, { node, field }) => withDefaults(components[document.nodes[node]?.component]?.schema ?? {}, document.nodes[node]?.data)[field];

// A Field Reference's value: what the node received for the field, else what its data holds.
function fieldValue(source, results) {
	const inputs = results[source.node]?.inputs;
	return inputs && source.field in inputs ? inputs[source.field] : source.stored;
}

// What an Expression edge delivers into a node of `component`: { value } once every Reference in it
// has a value and the result fills the input, { reason, message } when the result can't, {} while a
// Reference has no value yet.
function expressionPacket(edge, component, results) {
	const lookup = (ref) => {
		const source = edge.from.sources.get(referenceKey(ref));
		if (!source) return undefined;
		return source.field !== undefined ? fieldValue(source, results) : results[source.node]?.outputs?.[source.output];
	};
	let value;
	try {
		value = evaluateExpression(edge.from.tree, lookup);
	} catch (error) {
		return { reason: error.reason ?? "kind", message: error.message };
	}
	if (value === undefined) return {};
	const kind = typeof component?.inputs === "object" ? component.inputs[edge.to.input]?.kind : undefined;
	const fit = fitExpressionValue(value, kind);
	return fit.reason ? { reason: fit.reason, message: fit.reason === "value" ? `${value} isn't a usable number` : `a ${typeof value} can't fill a ${kind} input` } : fit;
}

// The Expressions into node `id` whose result can't fill their input, as its `broken` entries.
function expressionFailures(id, component, edges, results) {
	const failing = [];
	for (const edge of edges) {
		if (edge.to.node !== id || !isExpressionSource(edge.from)) continue;
		const { reason, message } = expressionPacket(edge, component, results);
		if (reason) failing.push({ edge: edge.edgeId, input: edge.to.input, reason, message });
	}
	return failing;
}

// A muted edge stays in the Document but evaluates as no connection, and so does a Reference that
// isn't live (see `brokenReferences`).
function isLive(edge, document, components) {
	return edgeEligible(edge, document.nodes, edge.reference && brokenReason(edge, document, components));
}

// An edge's `from` is { node, output } or, for a Reference from a Variable, { variable }.
export const isVariableSource = (from) => from.variable !== undefined;

// The writer node of each Variable name, as a Map (the last writer of a name wins).
function variableWriters(document, components) {
	const writers = new Map();
	for (const [id, node] of Object.entries(document.nodes)) {
		if (components[node.component]?.relation === "variable-writer") writers.set(node.data?.name ?? "", id);
	}
	return writers;
}

// The kind declared for a node's port (`side` is "inputs" or "outputs"), undefined when it declares
// none: "ANY" nodes, and nodes whose ports are named by their data or edges.
export function portKind(document, components, node, side, port) {
	const ports = components[document.nodes[node]?.component]?.[side];
	return typeof ports === "object" ? ports[port]?.kind : undefined;
}

// The kind a Variable carries: the declared kind of the output feeding its writer (the last unmuted
// edge into it), undefined while nothing, or nothing declaring a kind, feeds it.
export function variableKind(document, components, writer) {
	const feeding = orderedEdges(document.edges).map(([, edge]) => edge).filter((edge) => edge.to.node === writer && !edge.muted && edge.from.node in document.nodes);
	const edge = feeding.at(-1);
	return edge && portKind(document, components, edge.from.node, "outputs", edge.from.output);
}

// Every unmuted Reference that evaluation ignores, as [edge id, reason]: `missing` when its source
// node, output or Variable writer isn't there, `kind` when the source's kind differs from the input's.
// Muted ones are already off.
export function brokenReferences(document, components) {
	return Object.entries(document.edges)
		.filter(([, edge]) => edge.reference && !edge.muted && edge.to.node in document.nodes)
		.map(([id, edge]) => [id, brokenReason(edge, document, components)])
		.filter(([, reason]) => reason);
}

// A source declaring no kind is never judged `kind`, and one whose output names aren't fixed (a
// relation node, or `outputs` without entries such as a keyframes track) is never judged `missing`:
// its Reference stays live. An Expression is `syntax` when its text doesn't parse and `missing` when
// any Reference in it is; what its result fails is found as it evaluates (`expressionFailures`).
function brokenReason(edge, document, components) {
	const { from } = edge;
	if (isExpressionSource(from)) {
		if (typeof from.expression !== "string" || parseCached(from.expression).error) return "syntax";
		const missing = expressionReferences(from.expression).some((ref) => sourceMissing(ref, document, components));
		return missing ? "missing" : null;
	}
	if (sourceMissing(from, document, components)) return "missing";
	const kind = from.field !== undefined ? fieldKind(document, components, from) : isVariableSource(from) ? variableKind(document, components, variableWriters(document, components).get(from.variable)) : portKind(document, components, from.node, "outputs", from.output);
	const input = portKind(document, components, edge.to.node, "inputs", edge.to.input);
	return kind !== undefined && input !== undefined && kind !== input ? "kind" : null;
}

// The kind of a node's field, from its component's schema.
export const fieldKind = (document, components, { node, field }) => components[document.nodes[node]?.component]?.schema?.[field]?.kind;

// Whether a Reference's source isn't there: its Variable's writer, its node, or the node's output or
// field. A node whose output names aren't fixed (a relation node, or `outputs` without entries) has
// every output; one without a schema (an "ANY" node) has every field.
function sourceMissing(from, document, components) {
	if (isVariableSource(from)) return !variableWriters(document, components).has(from.variable);
	const source = document.nodes[from.node];
	if (!source) return true;
	const component = components[source.component];
	if (from.field !== undefined) return !!component?.schema && component.inputs !== "ANY" && !(from.field in component.schema);
	const outputs = component?.outputs;
	const named = typeof outputs === "object" && Object.keys(outputs).length > 0 && !component.relation;
	return named && !(from.output in outputs);
}

// Node data with every missing schema field filled from its default. Fields outside the schema
// are kept: "ANY" nodes (functions and variables) hold arbitrary keys.
export function withDefaults(schema, data = {}) {
	const filled = { ...data };
	for (const [field, { default: fallback }] of Object.entries(schema)) if (!(field in data)) filled[field] = fallback;
	return filled;
}

// Every edge into a node delivers a packet { [to.input]: outputs[from.output] }, in edge order
// (each edge's `order` key, see /core/edge-order.js). An edge must name both ports; one that doesn't delivers
// nothing. Upstream nodes with no result (errored) deliver nothing.
function packets(id, edges, results, component) {
	const delivered = [];
	for (const edge of edges) {
		if (edge.to.node !== id || edge.dependency) continue;
		if (isExpressionSource(edge.from)) {
			const { value } = expressionPacket(edge, component, results);
			if (value !== undefined && edge.to.input !== undefined) delivered.push({ edge, packet: { [edge.to.input]: value } });
			continue;
		}
		if (edge.from.field !== undefined && edge.to.input !== undefined) {
			const packet = { [edge.to.input]: fieldValue(edge.from, results) };
			delivered.push({ edge, packet: Object.defineProperty(packet, "source", { value: edge.from.node }) });
			continue;
		}
		if (edge.from.output === undefined || edge.to.input === undefined) continue;
		const outputs = results[edge.from.node]?.outputs;
		if (outputs === undefined) continue;
		const packet = { [edge.to.input]: outputs[edge.from.output] };
		// The source node rides along unenumerated, so a component can tell where a packet came from
		// (a Frame links each Handle to its node) without it ever showing up as a key.
		delivered.push({ edge, packet: Object.defineProperty(packet, "source", { value: edge.from.node }) });
	}
	return delivered;
}

// A typed slot takes the last delivered value, else node data (which holds the schema default).
// A collect slot gathers every delivered value in edge order. "ANY" merges every key over node data.
function resolveInputs(component, data, delivered) {
	const any = component.inputs === "ANY";
	const inputs = any ? { ...data } : {};
	if (!any) for (const [slot, declaration] of Object.entries(component.inputs)) inputs[slot] = declaration.collect ? [] : data[slot];
	const wired = new Set();
	const editableInputs = Object.create(null);
	for (const { edge, packet } of delivered) {
		for (const [key, value] of Object.entries(packet)) {
			if (value === undefined) continue;
			const declaration = any ? null : component.inputs[key];
			if (!any && !declaration) continue;
			wired.add(key);
			if (declaration?.collect) {
				inputs[key].push(value);
				continue;
			}
			inputs[key] = value;
			// Only the wire that supplied the value can receive an edit back.
			if (edge.from.output !== undefined && !handlesMuted(edge, false)) editableInputs[key] = edge.from;
			else delete editableInputs[key];
		}
	}
	return { inputs, wired: [...wired], editableInputs };
}

// Orders nodes so each comes after everything feeding it. Nodes on a cycle are set apart as
// `cyclic`; the rest, including nodes downstream of a cycle, are ordered without them.
function topologicalOrder(ids, edges) {
	const order = kahn(ids, edges);
	if (order.length === ids.length) return { order, cyclic: new Set() };
	const placed = new Set(order);
	const cyclic = new Set(ids.filter((id) => !placed.has(id) && reachesItself(id, edges)));
	const rest = ids.filter((id) => !cyclic.has(id));
	return {
		order: kahn(
			rest,
			edges.filter((e) => !cyclic.has(e.from.node) && !cyclic.has(e.to.node))
		),
		cyclic,
	};
}

function kahn(ids, edges) {
	const waiting = Object.fromEntries(ids.map((id) => [id, 0]));
	edges = edges.filter((edge) => edge.from.node !== undefined);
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
