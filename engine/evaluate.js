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

export function evaluateGraph(compiled, { document, components = compiled.components ?? {}, args, resources, time = 0, prev } = {}) {
	const nodes = document.nodes ?? {};
	const outputs = {};
	const handles = {};
	const results = {};
	const sameContext = prev && prev.args === args && prev.resources === resources;

	for (const id of compiled.cyclic) results[id] = { cyclic: true, inputs: {}, outputs: undefined, broken: EMPTY_BROKEN };

	for (const id of compiled.topoOrder) {
		const node = nodes[id];
		const component = components[node.component];
		const before = sameContext ? prev.results?.[id] : undefined;
		if (!component) {
			results[id] = { component: undefined, inputs: {}, outputs: undefined, broken: EMPTY_BROKEN, missingComponent: node.component };
			continue;
		}
		const data = withDefaults(component.schema, node.data);
		const { inputs: gathered, broken } = gather(compiled, id, node, component, data, { nodes, outputs, results, components });
		const inputs = before && shallowEqual(before.inputs, gathered) ? before.inputs : gathered;
		const stableData = before && shallowEqual(before.data, data) ? before.data : data;
		const timeSame = !component.time || prev?.time === time;

		let out;
		let handle;
		let failure;
		if (before && before.component === component && before.inputs === inputs && before.data === stableData && timeSame && before.passThrough === !!node.passThrough) {
			out = before.outputs;
			handle = prev.handles?.[id];
			failure = before.error;
		} else {
			const ctx = { id, time, args, resources };
			try {
				const fresh = node.passThrough ? inputs : component.transform ? component.transform(inputs, stableData, ctx) : {};
				out = before && shallowEqual(before.outputs, fresh) ? before.outputs : fresh;
			} catch (error) {
				out = {}; // one broken node never breaks the graph (principle 8): it shows its error and delivers nothing
				failure = error?.message ?? String(error);
			}
			if (failure === undefined && component.handle) {
				try {
					handle = component.handle(inputs, stableData, out, ctx);
				} catch (error) {
					failure = error?.message ?? String(error); // its outputs are still good
				}
			}
		}
		outputs[id] = out;
		if (handle !== undefined) handles[id] = handle;
		results[id] = { component, inputs, data: stableData, outputs: out, passThrough: !!node.passThrough, broken: broken.length ? broken : EMPTY_BROKEN, ...(failure && { error: failure }) };
	}
	return { outputs, handles, results, args, resources, time };
}

// What the edges into `id` deliver: { inputs, broken }. Static breaks (syntax, a missing wire source)
// come from the compiled graph; value-dependent ones (missing output, kind, value) are found here.
function gather(compiled, id, node, component, data, scope) {
	const inputs = {};
	const broken = [...(compiled.brokenByNode[id] ?? [])];
	const failed = new Set(broken.map((b) => b.edge));
	const schema = component.schema ?? {};
	for (const entry of incomingOf(compiled, id)) {
		if (failed.has(entry.id)) continue;
		const { edge } = entry;
		const input = edge.to.input;
		const kind = schema[input]?.kind;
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
		if (schema[input]?.collect) (inputs[input] ??= []).push(value);
		else inputs[input] = value;
	}
	return { inputs, broken };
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
