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

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

function same(a, b) {
	if (a === b) return true;
	if (a === null || b === null || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
	const keys = Object.keys(a);
	return keys.length === Object.keys(b).length && keys.every((key) => key in b && same(a[key], b[key]));
}
