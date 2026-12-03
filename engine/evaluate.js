// The evaluator: runs a CompiledGraph over a Document's data. DOM-free, pure.
//
// A component is a plain object { schema, transform(inputs, data, ctx), handle?, time? }. `schema`
// maps each field to { kind?, default?, collect? }; a schema field is both a data field and an input.
// `inputs` holds only what edges deliver (a collecting input gets an array in edge order, any other
// input takes the last edge); `data` is the node's data with schema defaults filled.
//
//   evaluateGraph(compiled, { document, components, args, resources, time, prev })
//     -> { outputs, handles, results, args, resources, time }
//   results[id] = { component, inputs, data, outputs, broken: [{ edge, input, reason, message }], cyclic?, error? }
//   (`error`: the message of a transform that threw; the node then delivers no outputs and the rest of the graph runs on.)
//
// Early cut-off: a node whose inputs and data are shallow-equal to `prev` (and, if its component has
// `time`, whose time is unchanged) is not run; its previous outputs object is reused, so nodes
// downstream of it see identical inputs and are skipped too. An Expression that can't deliver a value
// (`syntax`, `missing`, `kind`, `value`) is reported in `broken` and the input falls back to the
// node's own data.

import { evaluateExpression, fitExpressionValue, ExpressionError } from "./expression.js";
import { incomingOf } from "./graph.js";
import { componentInput, forwardedHandles, handlesEnabled, isMarksEdge } from "./handles.js";

const EMPTY_BROKEN = Object.freeze([]);

const shallowEqual = (a, b) => {
	if (a === b) return true;
	if (!a || !b) return false;
	const keys = Object.keys(a);
	if (keys.length !== Object.keys(b).length) return false;
	for (const key of keys) {
		const [x, y] = [a[key], b[key]];
		if (x === y) continue;
		if (Array.isArray(x) && Array.isArray(y) && x.length === y.length && x.every((v, i) => v === y[i])) continue;
		return false;
	}
	return true;
};

export const withDefaults = (schema = {}, data = {}) => {
	let filled = data;
	for (const [field, spec] of Object.entries(schema)) {
		if (!(field in data) && spec?.default !== undefined) filled = filled === data ? { ...data, [field]: spec.default } : { ...filled, [field]: spec.default };
	}
	return filled;
};

export function evaluateGraph(compiled, { document, components = compiled.components ?? {}, args, resources, time = 0, prev, root = compiled, calls = [], scope = "" } = {}) {
	const nodes = document.nodes ?? {};
	const outputs = {};
	const handles = {};
	const results = {};
	const resourceResults = {};
	const sameContext = prev && prev.args === args && prev.resources === resources;

	for (const id of compiled.cyclic) results[id] = { cyclic: true, inputs: {}, outputs: undefined, broken: EMPTY_BROKEN };

	for (const id of compiled.topoOrder) {
		const node = nodes[id];
		let component = components[node.component];
		const relation = component?.relation;
		let functionGraph;
		if (relation === "function-call") {
			const entry = Object.keys(nodes).find((key) => components[nodes[key].component]?.relation === "function-entry" && (nodes[key].data?.name ?? "") === (node.data?.name ?? ""));
			functionGraph = root.subgraphs.get(entry);
			const specified = nodes[entry]?.data?.return;
			if (specified && functionGraph?.return !== specified) functionGraph = functionGraph?.returns.get(specified);
			const names = Array.isArray(nodes[entry]?.data?.args) ? nodes[entry].data.args : [];
			const returnNode = nodes[functionGraph?.return];
			const returnNames = Array.isArray(returnNode?.data?.names) ? returnNode.data.names : ["marks"];
			const returnInputs = functionGraph ? incomingOf(functionGraph, functionGraph.return) : [];
			const ports = Object.fromEntries(returnNames.map((name) => [name, {}]));
			for (const { edge } of returnInputs) ports[edge.to.input] = components[nodes[edge.from?.node]?.component]?.outputs?.[edge.from.output] ?? {};
			component = { ...component, inputs: Object.fromEntries(names.filter((name) => typeof name === "string" && name).map((name) => [name, {}])), outputs: ports };
		}
		if (relation === "function-return") {
			const names = Array.isArray(node.data?.names) ? node.data.names : ["marks"];
			component = { ...component, inputs: Object.fromEntries([...names, ...incomingOf(compiled, id).map(({ edge }) => edge.to.input)].map((name) => [name, name === "marks" ? { kind: "marks" } : {}])) };
		}
		const before = sameContext ? prev.results?.[id] : undefined;
		if (!component) {
			results[id] = { component: undefined, inputs: {}, outputs: undefined, broken: EMPTY_BROKEN, missingComponent: node.component };
			continue;
		}
		const data = withDefaults(component.schema, node.data);
		const { inputs: gathered, broken, wired, editableInputs, inputHandles } = gather(compiled, id, node, component, data, { nodes, outputs, results, components });
		const inputs = before && shallowEqual(before.inputs, gathered) ? before.inputs : gathered;
		const stableData = before && shallowEqual(before.data, data) ? before.data : data;
		const timeSame = !component.time || prev?.time === time;
		const resourceId = scope ? JSON.stringify([scope, id]) : id;
		const revision = resources?.revision?.(resourceId);

		let out;
		let handle;
		let failure;
		if (before && before.component === component && before.inputs === inputs && before.data === stableData && timeSame && shallowEqual(before.wired, wired) && before.revision === revision && before.passThrough === !!node.passThrough) {
			out = before.outputs;
			handle = prev.handles?.[id];
			failure = before.error;
		} else {
			const ctx = { id, time, args, resources, wired,
				resource: (key, make, dispose) => resources?.get ? resources.get(resourceId, component, key, make, dispose) : make(),
				invalidate: () => resources?.invalidate?.(resourceId),
			};
			try {
				let fresh;
				if (relation === "function-entry") fresh = id === compiled.entry ? (args ?? {}) : {};
				else if (relation === "function-return") fresh = inputs;
				else if (relation === "function-call") {
					if (!functionGraph?.return) throw new Error(`invalid or unknown function "${node.data?.name ?? ""}"`);
					if (calls.includes(functionGraph.entry)) throw new Error(`function cycle: ${[...calls, functionGraph.entry].join(" → ")}`);
					const nested = evaluateGraph(functionGraph, { document, components, args: inputs, resources, time, root, calls: [...calls, functionGraph.entry], scope: resourceId });
					Object.assign(resourceResults, nested.resourceResults);
					const returned = nested.results[functionGraph.return];
					const failed = Object.values(nested.results).find((result) => result.error?.includes("function cycle"));
					if (failed || returned?.error) throw new Error((failed ?? returned).error);
					fresh = returned?.outputs ?? {};
					handle = { callResults: nested.results, returnHandles: returned?.inputHandles };
				} else fresh = node.passThrough ? inputs : component.transform ? component.transform(inputs, stableData, ctx) : {};
				out = before && shallowEqual(before.outputs, fresh) ? before.outputs : fresh;
			} catch (error) {
				out = error?.outputs ?? {}; // a failed resource can supply its last good picture
				failure = error?.message ?? String(error);
			}
			if (failure === undefined && !node.passThrough && typeof component.handle === "function") {
				try {
					handle = component.handle(inputs, stableData, out, ctx);
				} catch (error) {
					failure = error?.message ?? String(error); // its outputs are still good
				}
			}
		}
		outputs[id] = out;
		if (handle !== undefined) handles[id] = handle;
		const result = { component, inputs, data: stableData, outputs: out, revision, wired, editableInputs, inputHandles, passThrough: !!node.passThrough, broken: broken.length ? broken : EMPTY_BROKEN, ...(failure && { error: failure }) };
		try {
			const priorHandles = before?.inputHandles;
			const stableHandles = priorHandles && Object.keys(priorHandles).length === Object.keys(inputHandles).length &&
				Object.entries(inputHandles).every(([input, entries]) => priorHandles[input]?.length === entries.length &&
					entries.every(({ key, index, children }, i) => {
						const prior = priorHandles[input][i];
						return key === prior.key && index === prior.index && children === prior.children;
					}));
			result.handles = relation === "function-call" ? Object.entries(handle?.returnHandles ?? {}).flatMap(([output, entries]) => entries.flatMap(({ children, key }) => [{ key: `${id}:${output}:${key}`, node: id, output, handle: { passThrough: true, children, results: handle.callResults } }])) : stableHandles && before.component === component && before.inputs === inputs && before.outputs === out &&
				before.passThrough === result.passThrough && prev.handles?.[id] === handle ? before.handles : forwardedHandles(id, node, component, result, handle);
		} catch (error) {
			result.error = error?.message ?? String(error);
		}
		results[id] = result;
		resourceResults[resourceId] = result;
	}
	return { outputs, handles, results, resourceResults, args, resources, time };
}

// What the edges into `id` deliver: { inputs, broken }. Static breaks (syntax, a missing wire source)
// come from the compiled graph; value-dependent ones (missing output, kind, value) are found here.
function gather(compiled, id, node, component, data, scope) {
	const inputs = {};
	const broken = [...(compiled.brokenByNode[id] ?? [])];
	const failed = new Set(broken.map((b) => b.edge));
	const editableInputs = Object.create(null);
	const inputHandles = Object.create(null);
	const counts = Object.create(null);
	const argumentInputs = new Set();
	for (const entry of incomingOf(compiled, id)) {
		if (failed.has(entry.id)) continue;
		const { edge } = entry;
		const input = edge.to.input;
		const spec = componentInput(component, input);
		if (!spec && (component.inputs || component.schema?.[input]?.input === false)) continue;
		const kind = spec?.kind;
		if (scope.components[scope.nodes[edge.from?.node]?.component]?.relation === "function-entry") argumentInputs.add(input);
		let value;
		if (entry.tree) {
			const outcome = evaluateEntry(entry, kind, scope);
			if (outcome.reason) {
				broken.push({ edge: entry.id, input, reason: outcome.reason, message: outcome.message });
				continue;
			}
			value = outcome.value;
		} else {
			const outs = scope.outputs[edge.from.node];
			if (outs && !(edge.from.output in outs)) {
				broken.push({ edge: entry.id, input, reason: "missing", message: `no output "${edge.from.output}" on "${edge.from.node}"` });
				continue;
			}
			value = outs?.[edge.from.output];
		}
		if (value === undefined) continue;
		if (spec?.collect) (inputs[input] ??= []).push(value);
		else inputs[input] = value;
		const source = entry.tree ? (entry.bare ? entry.tree.ref : undefined) : edge.from;
		const sourceResult = source && scope.results[source.node];
		const marks = isMarksEdge({ ...edge, from: source ?? edge.from }, sourceResult?.component, component);
		const enabled = handlesEnabled(edge, marks) && spec?.handles !== false;
		if (!spec?.collect) {
			if (!entry.tree && !marks && enabled) editableInputs[input] = source;
			else delete editableInputs[input];
			delete inputHandles[input];
		}
		const index = counts[input] ?? 0;
		counts[input] = index + 1;
		const children = sourceResult?.handles;
		if (enabled && marks && children?.length && (source.output === (sourceResult.component?.handlesOutput ?? "marks") || sourceResult.component?.relation === "function-call")) {
			(inputHandles[input] ??= []).push({ key: entry.id, index, children: sourceResult.component?.relation === "function-call" ? children.filter((child) => child.output === source.output) : children });
		}
	}
	return { inputs, broken, wired: [...new Set([...Object.keys(inputs), ...argumentInputs])], editableInputs, inputHandles };
}

function evaluateEntry({ tree, bare }, kind, { nodes, outputs, results, components }) {
	const lookup = (ref) => {
		if (!Object.hasOwn(nodes, ref.node) || !results[ref.node] || results[ref.node].cyclic) return undefined;
		if (ref.field !== undefined) {
			const { inputs, data } = results[ref.node];
			if (!data) return undefined;
			return inputs && ref.field in inputs ? inputs[ref.field] : data[ref.field];
		}
		return outputs[ref.node]?.[ref.output];
	};
	let value;
	try {
		value = evaluateExpression(tree, lookup);
	} catch (error) {
		if (!(error instanceof ExpressionError)) throw error;
		return { reason: error.reason ?? "kind", message: error.message };
	}
	if (value === undefined) return { reason: "missing", message: "a reference has no value" };
	const fit = fitExpressionValue(value, kind, bare);
	if (fit.reason) return { reason: fit.reason, message: fit.reason === "value" ? `${value} isn't a usable number` : `a ${typeof value} can't fill a ${kind} input` };
	return fit;
}
