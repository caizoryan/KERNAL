// The Operations that turn one plain Document into another (core/operations.js shapes): what a
// merge changed, as a Viewer can apply it. Objects are compared key by key; an array that differs
// is replaced whole.

export function diff(before, after, path = []) {
	if (same(before, after)) return [];
	if (isObject(before) && isObject(after)) {
		const operations = [];
		for (const key of Object.keys(before)) if (!(key in after)) operations.push({ type: "remove", path: [...path, key] });
		for (const key of Object.keys(after)) {
			if (!(key in before)) operations.push({ type: "insert", path: [...path, key], value: structuredClone(after[key]) });
			else operations.push(...diff(before[key], after[key], [...path, key]));
		}
		return operations;
	}
	return [{ type: "set", path, value: structuredClone(after) }];
}

// Report overlapping edits at the smallest enclosing field both sides touched. An insertion,
// removal, or replacement of a container also overlaps edits to any of its children.
export function overlappingChanges(base, source, target) {
	const sourcePaths = new Set();
	const sourceAncestors = new Set();
	for (const { path } of diff(base, source)) {
		sourcePaths.add(JSON.stringify(path));
		for (let length = 1; length < path.length; length++) sourceAncestors.add(JSON.stringify(path.slice(0, length)));
	}
	const conflicts = new Map();
	for (const { path } of diff(base, target)) {
		const overlap = path.map((_, i) => path.slice(0, i + 1)).find((prefix) => sourcePaths.has(JSON.stringify(prefix))) ??
			(sourceAncestors.has(JSON.stringify(path)) ? path : null);
		if (!overlap) continue;
		conflicts.set(JSON.stringify(overlap), { path: overlap, base: at(base, overlap), source: at(source, overlap), target: at(target, overlap) });
	}
	return [...conflicts.values()];
}

const at = (value, path) => path.reduce((value, key) => value != null && Object.hasOwn(value, key) ? value[key] : undefined, value);
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

function same(a, b) {
	if (a === b) return true;
	if (a === null || b === null || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
	const keys = Object.keys(a);
	return keys.length === Object.keys(b).length && keys.every((key) => key in b && same(a[key], b[key]));
}
