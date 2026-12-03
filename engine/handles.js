// Evaluated marks carry visual Handle trees beside their plain values. Value Handles
// resolve edits through live Wires only when requested by the Board or Inspector.
export { fieldOperations as handleOperations } from "./edits.js";

export const componentInput = (component, input) =>
	component?.inputs ? component.inputs[input] : component?.schema?.[input]?.input === false ? undefined : component?.schema?.[input];

export function isMarksEdge(edge, source, target) {
	const output = source?.outputs?.[edge.from.output]?.kind;
	const input = componentInput(target, edge.to.input)?.kind;
	return (output ?? input) === "marks" || (output === undefined && input === undefined && (edge.from.output === "marks" || edge.to.input === "marks"));
}

export const handlesEnabled = (edge, marks) => edge.handles ?? marks;
export const offersHandles = (component) => typeof component?.handle === "function" || typeof component?.editOutput === "function" || Boolean(component?.handles && component.handles !== "none");

const EMPTY_HANDLES = Object.freeze([]);
const EMPTY_FIELDS = Object.freeze([]);

// The input entries keep their Wire order and delivered index even when a Wire's Handles are off.
export function forwardedHandles(id, node, component, result, own) {
	const output = component.handlesOutput ?? "marks";
	if (result.outputs?.[output] === undefined) return EMPTY_HANDLES;
	const mode = node.passThrough ? "pass" : component.handles;
	const direct = own && !node.passThrough ? [{ node: id, handle: own }] : EMPTY_HANDLES;
	if (mode === "none") return direct;
	const children = Object.entries(result.inputHandles).flatMap(([input, entries]) => entries.flatMap(({ key, children, index }) => {
		const perWire = own?.wireMatrices;
		const matrix = input === "marks" && perWire ? perWire[index] : undefined;
		if (input === "marks" && perWire && !matrix) return [];
		return [{ key, node: id, handle: { passThrough: true, children, matrix } }];
	}));
	if (mode === "level") return own ? [{ node: id, handle: { ...own, children } }] : EMPTY_HANDLES;
	const matrix = !node.passThrough && children.length && component.handleMatrix?.(result.inputs, result.data);
	return [...(matrix ? [{ node: id, handle: { passThrough: true, children, matrix } }] : children), ...direct];
}

function editTarget(results, document, node, input, value, { playing, time }) {
	const seen = new Set();
	let mapped = { input, value };
	while (results[node]?.wired?.includes(input)) {
		if (mapped.part !== undefined || seen.has(node)) return null;
		seen.add(node);
		const source = results[node].editableInputs?.[input];
		if (!source) return null;
		const result = results[source.node];
		const component = result?.component;
		if (!component?.editOutput || (component.time && playing)) return null;
		const { inputs, data, outputs, wired } = result;
		try {
			mapped = component.editOutput(source.output, mapped.value, { inputs, data, outputs, wired, time, stored: document.nodes[source.node]?.data ?? {} });
		} catch {
			return null;
		}
		if (typeof mapped?.input !== "string") return null;
		node = source.node;
		input = mapped.input;
	}
	return { ...mapped, node };
}

export function blockedHandleInputs(evaluation, document, node, { playing = false } = {}) {
	const result = evaluation?.results[node];
	return (result?.wired ?? EMPTY_FIELDS).filter((input) => !editTarget(evaluation.results, document, node, input, result.inputs[input], { playing, time: evaluation.time }));
}

// Full-field edits have to agree. Disjoint parts of a field merge once against the gesture's stored value.
export function routeHandleEdits(evaluation, document, fieldsByNode, { playing = false } = {}) {
	const results = evaluation?.results ?? {};
	const targets = new Map();
	for (const [node, fields] of Object.entries(fieldsByNode)) {
		if (!Object.hasOwn(document.nodes, node)) continue;
		for (const [input, value] of Object.entries(fields)) {
			const target = editTarget(results, document, node, input, value, { playing, time: evaluation?.time ?? 0 });
			if (!target || target.skip) continue;
			const key = JSON.stringify([target.node, target.input]);
			if (!targets.has(key)) targets.set(key, { ...target, edits: new Map() });
			const { edits } = targets.get(key);
			if (!edits.has(target.part)) edits.set(target.part, target);
			else if (!Object.is(edits.get(target.part)?.value, target.value)) edits.set(target.part, null);
		}
	}
	const fields = new Map();
	for (const { node, input, base, merge, edits } of targets.values()) {
		const whole = edits.get(undefined);
		const parts = [...edits].filter(([part, edit]) => part !== undefined && edit).map(([part, edit]) => [part, edit.value]);
		if (edits.has(undefined) ? !whole || edits.size !== 1 : !parts.length) continue;
		const value = whole ? whole.value : merge ? merge(base, parts) : { ...base, ...Object.fromEntries(parts) };
		if (!fields.has(node)) fields.set(node, []);
		fields.get(node).push([input, value]);
	}
	return Object.fromEntries([...fields].map(([node, entries]) => [node, Object.fromEntries(entries)]));
}

