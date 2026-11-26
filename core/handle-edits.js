export const valueHandle = Symbol.for("local-publisher.value-handle");

export const carriesMarks = (edge) => edge?.from?.output === "marks" || edge?.to?.input === "marks";
export const handlesMuted = (edge, marks = carriesMarks(edge)) => edge?.handlesMuted ?? !marks;

function editTarget(results, node, input, value, { document, playing, timedHandles } = {}) {
	const seen = new Set();
	let part, base, merge, skip;
	while (results[node]?.wired?.includes(input)) {
		if (part !== undefined || seen.has(node)) return null;
		seen.add(node);
		const source = results[node].editableInputs?.[input];
		if (!source) return null;
		let handle = results[source.node]?.ownHandle;
		if (!handle?.editOutput || (handle.timed && playing)) return null;
		if (handle.timed && timedHandles) {
			if (!timedHandles.has(source.node)) timedHandles.set(source.node, handle);
			handle = timedHandles.get(source.node);
		}
		const stored = document ? (document.nodes[source.node]?.data ?? {}) : undefined;
		const mapped = handle.editOutput(source.output, value, stored);
		if (!mapped) return null;
		({ node } = source);
		({ input, value, part, base, merge, skip } = mapped);
	}
	return { node, input, value, part, base, merge, skip };
}

export function blockedHandleInputs(results, node, options) {
	const { wired = [], inputs } = results[node] ?? {};
	return wired.filter((input) => !editTarget(results, node, input, inputs?.[input], options));
}

export function routeHandleEdits(results, fieldsByNode, document, options) {
	const context = { ...options, document };
	const targets = new Map();
	for (const [node, fields] of Object.entries(fieldsByNode)) {
		for (const [input, value] of Object.entries(fields)) {
			const target = editTarget(results, node, input, value, context);
			if (!target || target.skip) continue;
			const key = JSON.stringify([target.node, target.input]);
			if (!targets.has(key)) targets.set(key, { node: target.node, input: target.input, base: target.base, merge: target.merge, edits: new Map() });
			const { edits } = targets.get(key);
			if (!edits.has(target.part)) edits.set(target.part, target);
			else if (edits.get(target.part)?.value !== target.value) edits.set(target.part, null);
		}
	}
	const byNode = new Map();
	for (const { node, input, base, merge, edits } of targets.values()) {
		const whole = edits.get(undefined);
		const parts = [...edits].filter(([part, edit]) => part !== undefined && edit).map(([part, edit]) => [part, edit.value]);
		if (edits.has(undefined) ? !whole || edits.size !== 1 : !parts.length) continue;
		const value = whole ? whole.value : merge ? merge(base, parts) : { ...base, ...Object.fromEntries(parts) };
		if (!byNode.has(node)) byNode.set(node, []);
		byNode.get(node).push([input, value]);
	}
	return Object.fromEntries([...byNode].map(([node, fields]) => [node, Object.fromEntries(fields)]));
}
