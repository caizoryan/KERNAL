// Operations: the primitive changes to a Document (set, insert, remove at a path).
// Shared by the server (authoritative) and the browser (optimistic). DOM-free.

export function applyTransaction(document, transaction) {
	return applyWithInverse(document, transaction.operations).document;
}

// Applies operations all-or-nothing to a copy of the Document. Also returns the inverse:
// the operations that turn the result back into the original, already in reverse order.
export function applyWithInverse(document, operations) {
	const next = structuredClone(document);
	const inverse = operations.map((operation) => applyOperation(next, operation)).reverse();
	return { document: next, inverse };
}

// Applies one operation in place and returns its inverse.
function applyOperation(document, { type, path, value }) {
	if (!Array.isArray(path) || path.length === 0) throw new Error(`${type}: path must be a non-empty array`);
	const parent = walk(document, path.slice(0, -1));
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

function walk(document, path) {
	let at = document;
	for (const key of path) {
		if (at === null || typeof at !== "object" || !(key in at)) throw new Error(`nothing at ${path.join("/")}`);
		at = at[key];
	}
	if (at === null || typeof at !== "object") throw new Error(`${path.join("/")} is not a container`);
	return at;
}
