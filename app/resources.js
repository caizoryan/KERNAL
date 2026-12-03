// Evaluation-owned resources. A node keeps its slots until removal, a version change, or unmount.

export function createResources({ paintMarks, onInvalidate }) {
	const nodes = new Map();
	const revisions = new Map();
	let active = {};
	function release(id, entry) {
		nodes.delete(id);
		revisions.delete(id);
		for (const { value, dispose } of entry.slots.values()) dispose?.(value);
	}
	return {
		paintMarks,
		revision: (id) => revisions.get(id) ?? 0,
		invalidate(id) {
			if (!Object.hasOwn(active, id) && !nodes.has(id)) return;
			revisions.set(id, (revisions.get(id) ?? 0) + 1);
			onInvalidate();
		},
		get(id, component, key, make, dispose) {
			let entry = nodes.get(id);
			if (entry && entry.component !== component) {
				release(id, entry);
				entry = undefined;
			}
			if (!entry) nodes.set(id, entry = { component, slots: new Map() });
			if (!entry.slots.has(key)) entry.slots.set(key, { value: make(), dispose });
			return entry.slots.get(key).value;
		},
		finish(results) {
			active = results;
			for (const id of revisions.keys()) if (!Object.hasOwn(results, id)) revisions.delete(id);
			for (const [id, entry] of nodes) {
				if (results[id]?.component !== entry.component) release(id, entry);
			}
		},
	};
}
