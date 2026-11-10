// Operations: the primitive changes to a Document (set, insert, remove at a path).
// Shared by the server (authoritative) and the browser (optimistic). DOM-free.

export function applyTransaction(document, transaction) {
	return applyWithInverse(document, transaction.operations).document;
}

// Applies operations all-or-nothing and returns a new Document; the one passed in is never mutated.
// Only the containers on an operation's path are copied (once per call); everything else in the
// result is the same object as in the original. Also returns the inverse: the operations that turn
// the result back into the original, already in reverse order. Inverse values may be references
// into the original, which is safe because Documents are never mutated (ADR 0013).
export function applyWithInverse(document, operations) {
	const fresh = new WeakSet(); // containers created by this call, safe to change in place
	const root = copy(document, fresh);
	const inverse = operations.map((operation) => applyOperation(root, operation, fresh)).reverse();
	return { document: root, inverse };
}

function copy(container, fresh) {
	const clone = Array.isArray(container) ? container.slice() : { ...container };
	fresh.add(clone);
	return clone;
}

// Applies one operation to the (already copied) root, copying each container on its path that this
// call has not copied yet, and returns its inverse.
function applyOperation(root, { type, path, value }, fresh) {
	if (!Array.isArray(path) || path.length === 0) throw new Error(`${type}: path must be a non-empty array`);
	const parent = walk(root, path.slice(0, -1), fresh);
	const key = path.at(-1);

	if (type === "set") {
		mustExist(parent, key, path);
		const old = parent[key];
		parent[key] = structuredClone(value);
		return { type: "set", path, value: old };
	} else if (type === "insert") {
		if (Array.isArray(parent)) {
			if (!Number.isInteger(key) || key < 0 || key > parent.length) throw new Error(`insert: bad index ${path.join("/")}`);
			parent.splice(key, 0, structuredClone(value));
		} else if (key in parent) throw new Error(`insert: ${path.join("/")} already exists`);
		else parent[key] = structuredClone(value);
		return { type: "remove", path };
	} else if (type === "remove") {
		mustExist(parent, key, path);
		const old = parent[key];
		if (Array.isArray(parent)) parent.splice(key, 1);
		else delete parent[key];
		return { type: "insert", path, value: old };
	} else {
		throw new Error(`unknown operation "${type}"`);
	}
}

function mustExist(parent, key, path) {
	if (!(key in parent)) throw new Error(`nothing at ${path.join("/")}`);
}

function walk(root, path, fresh) {
	let at = root;
	for (const key of path) {
		if (at === null || typeof at !== "object" || !(key in at)) throw new Error(`nothing at ${path.join("/")}`);
		let child = at[key];
		if (child !== null && typeof child === "object" && !fresh.has(child)) at[key] = child = copy(child, fresh);
		at = child;
	}
	if (at === null || typeof at !== "object") throw new Error(`${path.join("/")} is not a container`);
	return at;
}
